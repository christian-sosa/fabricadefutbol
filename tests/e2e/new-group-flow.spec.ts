import { request as http, type Page } from "@playwright/test";

import { getCurrentMatchDateInput } from "../../src/lib/match-datetime";
import type { OrganizationStandingsResponse, UpdateMatchResultResponse } from "../../src/lib/query/types";
import { test, expect } from "./disposable-fixture";
import { submitMatchAction } from "./match-action";

test("crea grupo y plantel desde la UI; dos clientes compiten por el mismo resultado sin duplicar puntos ni figura", async ({ page, context, browser, isMobile, disposableAdmin }, testInfo) => {
  test.setTimeout(180_000);
  const { client, userId } = disposableAdmin;
  const group = await disposableAdmin.createGroupWithUi(page);

  await expect(page.getByRole("heading", { name: "Cargá jugadores", exact: true })).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  const sections = page.getByRole("navigation", { name: "Administración del grupo" }).getByRole("link");
  await expect(sections).toHaveCount(6);
  for (const section of await sections.all()) {
    const box = await section.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize(viewport);
  await page.goto(`/admin/new?org=${group.slug}`);
  await expect(page.getByRole("button", { name: "Crear grupo", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Solicitar otro grupo", exact: true })).toBeVisible();

  const names = Array.from({ length: 10 }, (_, index) => `E2E Alta Jugador ${String(index + 1).padStart(2, "0")}`);
  await page.getByRole("link", { name: "Volver", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin" && url.searchParams.get("org") === group.slug);
  const modality = page.getByRole("combobox", { name: "¿Cuántos juegan?", exact: true });
  await modality.focus();
  await modality.selectOption("5v5");
  await expect(page).toHaveURL((url) => url.searchParams.get("modality") === "5v5" && url.searchParams.get("org") === group.slug);
  await expect(page.getByText(/Para jugar 5 vs 5 necesitás 10 jugadores/)).toBeVisible();
  await expect(modality).toBeFocused();
  const continueToPlayers = page.getByRole("link", { name: "Continuar: cargar jugadores", exact: true });
  await expect(continueToPlayers).toHaveAttribute("href", `/admin/players?view=new&modality=5v5&org=${group.slug}`);
  await page.screenshot({ path: testInfo.outputPath("alta-paso.png"), animations: "disabled" });
  await continueToPlayers.click();
  await expect(page.getByRole("heading", { name: "Cargá tus primeros jugadores" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Editar planilla", exact: true })).toHaveCount(0);
  const list = [...names, names[0]].map((name, index) => `${index + 1}. ${name}`).join("\n");
  await page.getByLabel("Nombres de jugadores, uno por línea", { exact: true }).fill(list);
  await expect(page.getByRole("status", { name: "Vista previa de la lista" })).toHaveText("10 jugadores nuevos · 1 repetido · 10 activos al guardar");
  await page.screenshot({ path: testInfo.outputPath("alta-lista.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Cargar lista de jugadores", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "10 jugadores cargados." })).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-roster-player]")).toHaveCount(10);
  // Un grupo recién creado no debe heredar el archivo del grupo personal.
  await expect(page.getByRole("link", { name: /^Archivados/ })).toHaveCount(0);
  await expect(page.locator('input[name="archived"]')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("alta-plantel.png"), animations: "disabled" });
  const roster = await client.from("players").select("id, full_name, current_rating").eq("organization_id", group.id).order("full_name").throwOnError();
  expect(roster.data?.map(({ full_name }) => full_name)).toEqual(names);
  expect(roster.data?.map(({ current_rating }) => Number(current_rating))).toEqual(Array(10).fill(1000));

  await page.getByRole("link", { name: "Armar partido", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/matches/new" && url.searchParams.get("org") === group.slug);
  await expect(page.getByRole("combobox", { name: "Modalidad", exact: true })).toHaveValue("5v5");
  await page.locator('input[name="scheduledDate"]').fill(getCurrentMatchDateInput());
  await page.locator('input[name="scheduledTime"]').fill("20:00");
  await page.getByRole("button", { name: "Convocar a los 10", exact: true }).click();
  await expect(page.locator('input[name="playerIds"]:checked')).toHaveCount(10);
  const generate = page.getByRole("button", { name: "Crear partido y generar equipos", exact: true });
  const manual = page.getByRole("button", { name: "Crear partido con equipos manuales", exact: true });
  await page.getByRole("button", { name: "Armar a mano", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Armado manual de equipos" })).toBeFocused();
  await expect(generate).toHaveCount(0);
  await expect(manual).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("alta-manual.png"), animations: "disabled" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByRole("button", { name: "Volver a automático" }).click();
  await expect(manual).toHaveCount(0);
  await submitMatchAction(generate, "crear");
  await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
  const matchId = new URL(page.url()).pathname.split("/").at(-1)!;
  const secondOption = await client.from("team_options").select("id")
    .eq("match_id", matchId).eq("option_number", 2).single().throwOnError();
  await page.getByRole("button", { name: /^Opción 2\b/ }).click();
  await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opción", exact: true }), "confirmar");
  await expect(page).toHaveURL((url) => url.pathname === `/matches/${matchId}` && url.searchParams.get("org") === group.slug);
  const confirmed = await client.from("matches").select("status, confirmed_option_id")
    .eq("id", matchId).eq("organization_id", group.id).single().throwOnError();
  expect(confirmed.data).toEqual({ status: "confirmed", confirmed_option_id: secondOption.data!.id });

  await page.evaluate(() => {
    window.open = (url) => { document.documentElement.dataset.e2eSharedUrl = String(url); return null; };
  });
  await page.getByRole("button", { name: "Compartir en WhatsApp", exact: true }).click();
  const target = new URL((await page.locator("html").getAttribute("data-e2e-shared-url"))!);
  expect(target.protocol).toBe(isMobile ? "whatsapp:" : "https:");
  expect(target.hostname).toBe(isMobile ? "send" : "web.whatsapp.com");
  const shared = new URL(target.searchParams.get("text")!.trim().split("\n").at(-1)!);
  expect(shared.pathname).toBe(`/matches/${matchId}`);
  expect(shared.searchParams.get("org")).toBe(group.slug);
  const anonymous = await browser.newContext();
  try {
    const visitor = await anonymous.newPage();
    await visitor.goto(shared.toString());
    const publicPlayers = visitor.getByRole("heading", { name: "Equipos confirmados", exact: true }).locator("..").getByRole("listitem");
    await expect(publicPlayers).toHaveCount(10);
    await expect(visitor.getByRole("link", { name: "Armar formación", exact: true })).toHaveCount(0);
    // List names share a span with avatar initials. Identify each participant by
    // the avatar's exact accessible name and assert the visible row text too.
    for (const name of names) {
      const row = publicPlayers.filter({ has: visitor.getByRole("img", { name: `Avatar de ${name}`, exact: true }) });
      await expect(row).toHaveCount(1);
      await expect(row).toBeVisible();
      await expect(row).toContainText(name);
    }
    await visitor.goto(`/admin/matches/${matchId}/result?org=${group.slug}`);
    await expect(visitor).toHaveURL((url) => url.pathname === "/admin/login");
    const denied = await visitor.request.patch(`/api/admin/organizations/${group.id}/matches/${matchId}/result`, {
      data: { expectedVersion: 0, scoreA: 9, scoreB: 0 }
    });
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toMatchObject({ error: expect.stringMatching(/iniciar sesion|no autorizado/i) });
  } finally {
    await anonymous.close();
  }

  await page.goto(`/admin/matches/${matchId}/result?org=${group.slug}`);
  const payload = page.locator('input[name="lineupPayload"]');
  await expect(payload).toHaveValue(/"assignments"/);
  const lineup = JSON.parse(await payload.inputValue()) as { assignments: Array<{ participantId: string; team: "A" | "B" }> };
  expect(lineup.assignments.map(({ participantId }) => participantId).sort()).toEqual(roster.data!.map(({ id }) => `player:${id}`).sort());
  expect(lineup.assignments.filter(({ team }) => team === "A")).toHaveLength(5);
  expect(lineup.assignments.filter(({ team }) => team === "B")).toHaveLength(5);
  const version = Number(await page.locator('input[name="expectedVersion"]').inputValue());
  const storageState = await context.storageState();
  const firstClient = await http.newContext({ baseURL: new URL(page.url()).origin, storageState });
  const secondClient = await http.newContext({ baseURL: new URL(page.url()).origin, storageState });
  const endpoint = `/api/admin/organizations/${group.id}/matches/${matchId}/result`;
  const contestants = [
    { expectedVersion: version, scoreA: 3, scoreB: 1, mvpParticipantId: `player:${roster.data![0].id}`, lineup },
    { expectedVersion: version, scoreA: 1, scoreB: 3, mvpParticipantId: `player:${roster.data![1].id}`, lineup }
  ];
  try {
    await disposableAdmin.assertSafe();
    // Independent HTTP clients dispatch together; this is a real write race,
    // unlike submitting an already-stale form after another request finished.
    const responses = await Promise.all([
      firstClient.patch(endpoint, { data: contestants[0] }),
      secondClient.patch(endpoint, { data: contestants[1] })
    ]);
    expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
    const winningIndex = responses[0].status() === 200 ? 0 : 1;
    const accepted = contestants[winningIndex];
    expect(await responses[winningIndex].json() as UpdateMatchResultResponse).toMatchObject({ success: true, firstFinished: true, resultVersion: version + 1 });
    expect(await responses[1 - winningIndex].json()).toMatchObject({ error: expect.stringMatching(/cambio mientras lo editabas/i) });

    const storedMatch = await client.from("matches").select("status, result_version").eq("id", matchId).eq("organization_id", group.id).single().throwOnError();
    expect(storedMatch.data).toEqual({ status: "finished", result_version: version + 1 });
    const storedResult = await client.from("match_result").select("score_a, score_b, mvp_player_id, created_by").eq("match_id", matchId).single().throwOnError();
    expect(storedResult.data).toEqual({ score_a: accepted.scoreA, score_b: accepted.scoreB, mvp_player_id: accepted.mvpParticipantId.slice("player:".length), created_by: userId });
    const history = await client.from("rating_history").select("player_id, delta, reason").eq("match_id", matchId).throwOnError();
    expect(history.data).toHaveLength(10);
    expect(new Set(history.data!.map(({ player_id }) => player_id)).size).toBe(10);
    expect(history.data!.every(({ reason }) => reason === "match_result")).toBe(true);
    const expectedWinner = accepted.scoreA > accepted.scoreB ? "A" : "B";
    const expectedPoints = Object.fromEntries(lineup.assignments.map(({ participantId, team }) => [participantId.slice("player:".length), team === expectedWinner ? 1010 : 990]));
    expect(Object.fromEntries(history.data!.map(({ player_id, delta }) => [player_id, 1000 + Number(delta)]))).toEqual(expectedPoints);
    const response = await page.request.get(`/api/organizations/${group.id}/standings?season=current`);
    expect(response.ok()).toBe(true);
    const { standings } = await response.json() as OrganizationStandingsResponse;
    expect(standings).toHaveLength(10);
    expect(new Set(standings.map(({ playerId }) => playerId)).size).toBe(10);
    expect(Object.fromEntries(standings.map(({ playerId, currentRating }) => [playerId, currentRating]))).toEqual(expectedPoints);
    expect(standings.reduce((total, player) => total + (player.mvpCount ?? 0), 0)).toBe(1);
    expect(standings.find(({ playerId }) => playerId === storedResult.data!.mvp_player_id)?.mvpCount).toBe(1);
    await page.goto(`/matches/${matchId}?org=${group.slug}`);
    await expect(page.getByRole("group", { name: `Negro ${accepted.scoreA}, Blanco ${accepted.scoreB}`, exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(`Figura del partido: ${names[winningIndex]}`, { exact: true })).toBeVisible();

    await page.goto(`/admin/matches/${matchId}?org=${group.slug}`);
    await page.getByRole("link", { name: "Eliminar partido", exact: true }).click();
    const deleteButton = page.getByRole("button", { name: "Borrar partido", exact: true });
    await expect(deleteButton).toBeVisible();
    const [confirmation] = await Promise.all([
      page.waitForEvent("dialog", { timeout: 10_000 }).then(async (dialog) => {
        const message = dialog.message();
        await dialog.dismiss();
        return message;
      }),
      deleteButton.click()
    ]);
    expect(confirmation).toContain("5v5");
    expect((await client.from("matches").select("status").eq("id", matchId).single().throwOnError()).data).toEqual({ status: "finished" });

    page.once("dialog", (dialog) => dialog.accept());
    await deleteButton.click();
    await expect(page).toHaveURL((url) => url.pathname === "/admin/matches" && url.searchParams.get("org") === group.slug);
    await expect(page.getByRole("status").filter({ hasText: "Partido eliminado." })).toBeVisible();
    expect((await client.from("matches").select("id").eq("id", matchId).maybeSingle().throwOnError()).data).toBeNull();
    const updatedResponse = await page.request.get(`/api/organizations/${group.id}/standings?season=current`);
    expect(updatedResponse.ok()).toBe(true);
    const updated = await updatedResponse.json() as OrganizationStandingsResponse;
    expect(Object.fromEntries(updated.standings.map(({ playerId, currentRating }) => [playerId, currentRating]))).toEqual(
      Object.fromEntries(roster.data!.map(({ id, current_rating }) => [id, Number(current_rating)]))
    );
    expect(updated.standings.reduce((total, player) => total + (player.mvpCount ?? 0), 0)).toBe(0);
  } finally {
    await Promise.all([firstClient.dispose(), secondClient.dispose()]);
  }

  await test.step("Intercambiar dos jugadores en el armado manual y publicar los equipos elegidos", async () => {
    await disposableAdmin.assertSafe();
    await page.goto(`/admin/matches/new?modality=5v5&org=${group.slug}`);
    await page.locator('input[name="scheduledDate"]').fill(getCurrentMatchDateInput());
    await page.locator('input[name="scheduledTime"]').fill("21:00");
    await page.getByRole("button", { name: "Convocar a los 10", exact: true }).click();
    await page.getByRole("button", { name: "Armar a mano", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Armado manual de equipos" })).toBeFocused();

    const side = (team: string) => page.getByRole("group", { name: `Equipo ${team}`, exact: true });
    const swapButton = (team: string, name: string) => side(team).getByRole("button", { name: `Intercambiar a ${name}`, exact: true });
    const participants = async (team: string) => {
      const buttons = side(team).getByRole("button", { name: /^Intercambiar a / });
      await expect(buttons).toHaveCount(5);
      return buttons.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")!.slice("Intercambiar a ".length)));
    };
    // La propuesta inicial puede variar. El intercambio debe respetar los otros ocho lugares.
    const black = await participants("Negro");
    const white = await participants("Blanco");
    expect([...black, ...white].sort()).toEqual(names);
    await swapButton("Negro", black[0]).click();
    await swapButton("Blanco", white[0]).click();
    await expect(swapButton("Negro", white[0])).toBeVisible();
    await expect(swapButton("Blanco", black[0])).toBeVisible();

    await submitMatchAction(manual, "crear");
    await expect(page).toHaveURL((url) => /^\/matches\/[0-9a-f-]{36}$/.test(url.pathname) && url.searchParams.get("org") === group.slug);
    const teams = page.getByRole("heading", { name: "Equipos confirmados", exact: true }).locator("..");
    const expectPublishedTeam = async (team: string, expected: string[]) => {
      const rows = teams.getByText(team, { exact: true }).locator("..").getByRole("listitem");
      await expect(rows).toHaveCount(5);
      for (const name of expected) await expect(rows.filter({ hasText: name })).toBeVisible();
    };
    await expectPublishedTeam("Negro", [white[0], ...black.slice(1)]);
    await expectPublishedTeam("Blanco", [black[0], ...white.slice(1)]);
  });

  await test.step("Dos pestañas disputan el último cupo de administración y se reutiliza al cancelar", async () => {
    await disposableAdmin.assertSafe();
    const path = `/admin/admins?org=${group.slug}`;
    const [first, second, left, right] = ["uno", "dos", "tres", "cuatro"].map((name) => `${name}-${group.id}@example.test`);
    const emailField = (tab: Page) => tab.getByLabel("Email del nuevo administrador", { exact: true });
    const submit = (tab: Page) => tab.getByRole("button", { name: "Generar invitación", exact: true });
    const cancellations = (tab: Page) => tab.getByRole("button", { name: "Cancelar invitación", exact: true });
    const visibleInvite = (tab: Page, email: string) => tab.getByText(email, { exact: true });
    const inviteRows = async () => {
      const { data } = await client.from("organization_invites").select("email, status, invited_by")
        .eq("organization_id", group.id).order("email").throwOnError();
      return data;
    };
    const pending = (email: string) => ({ email, status: "pending", invited_by: userId });

    // Con el creador y dos invitaciones vigentes queda exactamente un lugar libre.
    await page.goto(path);
    for (const email of [first, second]) {
      await emailField(page).fill(email);
      await submit(page).click();
      await expect(visibleInvite(page, email)).toBeVisible();
    }
    const other = await context.newPage();
    try {
      await other.goto(path);
      const attempts = [{ tab: page, email: left }, { tab: other, email: right }];
      for (const { tab, email } of attempts) {
        await expect(cancellations(tab)).toHaveCount(2);
        await emailField(tab).fill(email);
      }
      await disposableAdmin.assertSafe();
      const outcomes = await Promise.all(attempts.map(async ({ tab, email }) => {
        await submit(tab).click();
        const full = tab.getByRole("alert").filter({ hasText: "4 administradores" });
        await expect(visibleInvite(tab, email).or(full)).toBeVisible();
        return { tab, email, rejected: await full.isVisible() };
      }));
      expect(outcomes.filter(({ rejected }) => rejected)).toHaveLength(1);
      const winner = outcomes.find(({ rejected }) => !rejected)!;
      const loser = outcomes.find(({ rejected }) => rejected)!;
      await expect(cancellations(winner.tab)).toHaveCount(3);
      await expect(visibleInvite(loser.tab, loser.email)).toHaveCount(0);
      expect(await inviteRows()).toEqual([first, second, winner.email].sort().map(pending));

      await disposableAdmin.assertSafe();
      await visibleInvite(winner.tab, winner.email).locator("..")
        .getByRole("button", { name: "Cancelar invitación", exact: true }).click();
      await expect(cancellations(winner.tab)).toHaveCount(2);
      await expect(visibleInvite(winner.tab, winner.email)).toHaveCount(0);
      await emailField(winner.tab).fill(loser.email);
      await submit(winner.tab).click();
      await expect(visibleInvite(winner.tab, loser.email)).toBeVisible();
      await expect(cancellations(winner.tab)).toHaveCount(3);
      expect(await inviteRows()).toEqual([first, second, left, right].sort().map((email) =>
        email === winner.email ? { ...pending(email), status: "revoked" } : pending(email)
      ));
    } finally {
      await other.close();
    }
  });
});
