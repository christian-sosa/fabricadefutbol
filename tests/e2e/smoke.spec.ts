import { test, expect, type Page, type Request } from "@playwright/test";

import { E2E_ORGANIZATION_ID, E2E_PLAYER_IDS } from "./test-data";
import { submitMatchAction } from "./match-action";
import { getCurrentMatchDateInput } from "../../src/lib/match-datetime";

const ORG_SLUG = process.env.E2E_ORG_SLUG ?? "e2e-fabrica";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;

test.describe.configure({ mode: "serial" });

async function followPublicNav(page: Page, label: string) {
  const link = page.getByRole("link", { name: label, exact: true }).filter({visible: true}).first();
  const menu = page.getByRole("button", {name: "Abrir menu", exact: true}).filter({visible: true});
  // Streaming may resolve the URL before the header is ready on a cold CI server.
  await expect(link.or(menu).first()).toBeVisible();
  if (await menu.isVisible() && !await link.isVisible()) {
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole("button", {name: "Cerrar menu", exact: true})).toHaveAttribute("aria-expanded", "true");
  }
  await expect(link).toBeVisible();
  await link.click();
}

async function expectGroupPath(page: Page, pathname: string) {
  await expect(page).toHaveURL((url) =>
    url.pathname === pathname && url.searchParams.get("org") === ORG_SLUG
  );
}

test("mantiene la organizacion al navegar por la parte publica", async ({ page }) => {
  await page.goto(`/?org=${ORG_SLUG}`);

  await expectGroupPath(page, "/");
  await followPublicNav(page, "Grupos");
  await expectGroupPath(page, "/groups");

  await followPublicNav(page, "Ranking");
  await expectGroupPath(page, "/ranking");

  await page.goto(`/players?org=${ORG_SLUG}`);
  await expectGroupPath(page, "/ranking");

  await followPublicNav(page, "Historial");
  await expectGroupPath(page, "/matches");
});

type Standing = { playerId: string; playerName: string; currentRating: number; mvpCount: number; matchesPlayed: number };
async function standingsFor(page: Page, season: "current" | "all" = "current") {
  const response = await page.request.get(`/api/organizations/${E2E_ORGANIZATION_ID}/standings?season=${season}`);
  expect(response.ok()).toBe(true);
  return (await response.json() as {standings: Standing[]}).standings;
}
const points = (standings: Standing[]) => Object.fromEntries(standings.map((row) => [row.playerId, row.currentRating]));

async function confirmedPlayerTeams(page: Page) {
  const payload = page.locator('input[name="lineupPayload"]');
  await expect(payload).toHaveValue(/"assignments"/);
  const { assignments } = JSON.parse(await payload.inputValue()) as {
    assignments: Array<{ participantId: string; team: string }>;
  };
  expect(assignments.map(({ participantId }) => participantId).sort())
    .toEqual(E2E_PLAYER_IDS.map((id) => `player:${id}`).sort());
  expect(assignments.filter(({ team }) => team === "A")).toHaveLength(5);
  expect(assignments.filter(({ team }) => team === "B")).toHaveLength(5);
  return Object.fromEntries(assignments.map(({ participantId, team }) => {
    if (team !== "A" && team !== "B") throw new Error("El fixture debe confirmar cinco jugadores por equipo.");
    return [participantId.slice("player:".length), team];
  })) as Record<string, "A" | "B">;
}

// The business rule is independent of the returned rankings: winners gain 10,
// losers lose 10, and an MVP never changes either delta.
function expectedPointsAfterWin(teams: Record<string, "A" | "B">, winner: "A" | "B", before: Record<string, number>) {
  return Object.fromEntries(E2E_PLAYER_IDS.map((id) => [id, before[id] + (teams[id] === winner ? 10 : -10)]));
}

async function expectNoHorizontalOverflow(page: Page) {
  const documentSize = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(documentSize.width).toBeLessThanOrEqual(documentSize.viewport + 1);
}

test("login, resultado, reintento, edicion concurrente y correccion historica conservan los puntos", async ({ page, context }, testInfo) => {
  test.setTimeout(180_000);
  const originalViewport = page.viewportSize()!;
  await page.goto(`/admin/login?next=${encodeURIComponent(`/admin?org=${ORG_SLUG}`)}`);

  const loginForm = page.locator("form").filter({
    has: page.getByRole("button", { name: "Ingresar con email", exact: true })
  });

  await loginForm.getByLabel("Email", { exact: true }).fill(ADMIN_EMAIL);
  await loginForm.getByLabel("Contraseña", { exact: true }).fill(ADMIN_PASSWORD);
  await loginForm.getByRole("button", { name: "Ingresar con email", exact: true }).click();
  await expectGroupPath(page, "/admin");
  const onboarding = page.locator("section").filter({ has: page.getByText("Tu próximo paso", { exact: true }) });
  await expect(onboarding.getByRole("heading")).toBeVisible();
  await expect(onboarding.getByRole("link", { name: /^Continuar:/ })).toBeVisible();
  const progress = onboarding.getByRole("list", { name: "Progreso del primer partido" });
  await expect(progress.getByRole("listitem")).toHaveCount(3);
  await expect(progress.locator('[aria-current="step"]')).toHaveCount(1);

  // This is the accredited disposable fixture; exercise real saved names without altering points.
  const longPlayerName = "E2E Jugador con nombre largo para una pantalla chica";
  await page.goto(`/admin/players?org=${ORG_SLUG}`);
  await page.locator(`input[name="organizationId"][value="${E2E_ORGANIZATION_ID}"]`).first().waitFor({ state: "attached" });
  await page.locator(`#player-${E2E_PLAYER_IDS[9]} input[name="fullName"]`).fill(longPlayerName);
  await page.getByRole("button", { name: "Guardar toda la planilla", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Se guardaron todos los cambios de la planilla." })).toBeVisible();

  await page.setViewportSize({ width: 320, height: originalViewport.height });
  await page.goto(`/admin/matches/new?org=${ORG_SLUG}`);

  const firstDate = getCurrentMatchDateInput();
  await page.locator('input[name="scheduledDate"]').fill(firstDate);
  await page.locator('input[name="scheduledTime"]').fill("20:00");
  await page.locator('select[name="modality"]').selectOption("5v5");

  const createMatch = page.getByRole("button", { name: "Crear partido y generar equipos", exact: true });
  for (const playerId of E2E_PLAYER_IDS.slice(0, 9)) {
    await page.locator(`input[name="playerIds"][value="${playerId}"]`).check();
  }
  await expect(createMatch).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("Falta 1 convocado");
  await page.locator(`input[name="playerIds"][value="${E2E_PLAYER_IDS[9]}"]`).check();
  await expect(createMatch).toBeEnabled();

  const longName = page.getByText(longPlayerName, { exact: true });
  await expect(longName).toBeVisible();
  await longName.scrollIntoViewIfNeeded();
  const nameBounds = await longName.boundingBox();
  const playsBounds = await page.getByRole("checkbox", { name: `Juega ${longPlayerName}`, exact: true }).boundingBox();
  expect(nameBounds).not.toBeNull();
  expect(playsBounds).not.toBeNull();
  expect(nameBounds!.x).toBeGreaterThanOrEqual(0);
  expect(nameBounds!.x + nameBounds!.width).toBeLessThanOrEqual(320);
  expect(playsBounds!.y).toBeGreaterThanOrEqual(nameBounds!.y + nameBounds!.height);
  expect(await longName.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  const avatarBounds = await page.getByRole("img", {name: `Avatar de ${longPlayerName}`, exact: true}).boundingBox();
  expect(avatarBounds).not.toBeNull();
  expect(Math.abs(avatarBounds!.width - avatarBounds!.height)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
  const rosterScreenshot = testInfo.outputPath("new-match-320px.png");
  await page.screenshot({ path: rosterScreenshot, animations: "disabled" });
  await testInfo.attach("new-match-320px", { path: rosterScreenshot, contentType: "image/png" });

  await page.locator(`input[name="goalkeeperPlayerIds"][value="${E2E_PLAYER_IDS[0]}"]`).check();
  await expect(createMatch).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("Elegiste un arquero");
  await page.locator(`input[name="goalkeeperPlayerIds"][value="${E2E_PLAYER_IDS[5]}"]`).check();
  await expect(createMatch).toBeEnabled();

  await submitMatchAction(createMatch, "crear");
  await page.setViewportSize(originalViewport);
  await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
  await expect(page.getByRole("heading", { name: "Opciones de equipos", exact: true })).toBeVisible();

  const matchId = page.url().match(/\/admin\/matches\/([^?]+)/)?.[1];
  expect(matchId).toBeTruthy();

  await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opción" }).first(), "confirmar");
  await expectGroupPath(page, `/matches/${matchId}`);
  await expect(page.getByText("Resultado pendiente.")).toBeVisible();

  await page.goto(`/admin/matches/${matchId}/result?org=${ORG_SLUG}`);
  await expect(page.getByText(/Cargar resultado|Corregir resultado/)).toBeVisible();
  const firstTeams = await confirmedPlayerTeams(page);
  const initialPoints = Object.fromEntries(E2E_PLAYER_IDS.map((id) => [id, 1000]));
  expect(points(await standingsFor(page))).toEqual(initialPoints);
  const expectedFirstPoints = expectedPointsAfterWin(firstTeams, "A", initialPoints);
  await page.setViewportSize({ width: 768, height: 1024 });

  await page.locator('input[name="scoreA"]').fill("3");
  await page.locator('input[name="scoreB"]').fill("2");
  const initialNotes = "Acta E2E: verificar el invitado antes de guardar.";
  await page.getByRole("textbox", { name: "Notas opcionales", exact: true }).fill(initialNotes);
  await page.getByLabel("MVP del partido").selectOption(`player:${E2E_PLAYER_IDS[0]}`);
  await expect(page.getByText(/La figura es opcional y no suma puntos/)).toBeVisible();

  const resultEndpoint = `/api/admin/organizations/${E2E_ORGANIZATION_ID}/matches/${matchId}/result`;
  const resultForm = page.locator("form").filter({ has: page.locator('input[name="scoreA"]') });
  let resultRequests = 0;
  const countResultRequest = (request: Request) => {
    if (new URL(request.url()).pathname === resultEndpoint && request.method() === "PATCH") resultRequests += 1;
  };
  page.on("request", countResultRequest);
  const guestsSummary = page.locator("summary").filter({ hasText: "Invitados y reemplazos" });
  await guestsSummary.click();
  await page.getByRole("button", { name: "Agregar invitado", exact: true }).click();
  await page.getByRole("textbox", { name: "Nombre del invitado de reemplazo 1", exact: true }).fill("Refuerzo pendiente");
  await guestsSummary.click();
  await page.getByRole("button", { name: /Guardar resultado y finalizar|Guardar correccion/ }).click();

  await expect(resultForm.getByRole("alert")).toContainText("Completá el nombre y el nivel del invitado 1");
  const guestLevel = page.getByRole("combobox", { name: "Nivel de Refuerzo pendiente", exact: true });
  await expect(guestLevel).toBeVisible();
  await expect(guestLevel).toBeFocused();
  await expect(guestLevel).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('input[name="scoreA"]')).toHaveValue("3");
  await expect(page.locator('input[name="scoreB"]')).toHaveValue("2");
  await expect(page.getByRole("textbox", { name: "Notas opcionales", exact: true })).toHaveValue(initialNotes);
  expect(resultRequests).toBe(0);
  await expectNoHorizontalOverflow(page);
  const resultScreenshot = testInfo.outputPath("result-guests-768px.png");
  await page.screenshot({ path: resultScreenshot, animations: "disabled" });
  await testInfo.attach("result-guests-768px", { path: resultScreenshot, contentType: "image/png" });
  await guestLevel.selectOption("3");
  await expect(resultForm.getByRole("alert")).toHaveCount(0);
  expect(resultRequests).toBe(0);
  await page.getByRole("button", { name: "Quitar", exact: true }).click();
  await page.getByRole("button", { name: /Guardar resultado y finalizar|Guardar correccion/ }).click();

  await expect(page.getByText(/Resultado guardado\./)).toBeVisible();
  expect(resultRequests).toBe(1);
  page.off("request", countResultRequest);
  await page.setViewportSize(originalViewport);

  await page.goto(`/matches/${matchId}?org=${ORG_SLUG}`);
  await expect(page.getByRole("group", { name: "Negro 3, Blanco 2", exact: true })).toBeVisible();
  await expect(page.getByText("Ganó Negro")).toBeVisible();
  await expect(page.getByText("Figura del partido: E2E Jugador 1", { exact: true })).toBeVisible();

  const standings = await standingsFor(page);
  expect(standings).toHaveLength(10);
  expect(points(standings)).toEqual(expectedFirstPoints);
  const mvp = standings.find((player) => player.playerId === E2E_PLAYER_IDS[0]);
  expect(mvp?.mvpCount).toBe(1);
  expect(standings.filter((player) => player.currentRating === mvp?.currentRating)[0]?.playerId).toBe(E2E_PLAYER_IDS[0]);

  await page.setViewportSize({ width: 320, height: originalViewport.height });
  await page.goto(`/groups?org=${ORG_SLUG}`);
  const groupRanking = page.getByRole("heading", { name: "Ranking actual", exact: true })
    .locator("..").locator("..").locator("..");
  await expect(groupRanking.getByText("Top 5 de la temporada actual.", { exact: true })).toBeVisible();
  for (const column of ["Jugador", "Puntos", "PJ"]) {
    await expect(groupRanking.getByText(column, { exact: true })).toBeVisible();
  }
  const groupRankingRows = groupRanking.getByRole("listitem");
  await expect(groupRankingRows).toHaveCount(5);
  for (const [index, leader] of standings.slice(0, 5).entries()) {
    expect(leader.matchesPlayed).toBe(1);
    const link = groupRankingRows.nth(index).getByRole("link");
    await expect(link).toHaveAccessibleName(`Ver ranking de ${leader.playerName}: ${expectedFirstPoints[leader.playerId]} puntos, 1 partido jugado`);
    const columns = link.locator(":scope > span");
    await expect(columns.nth(0)).toContainText(leader.playerName);
    await expect(columns.nth(1)).toHaveText(String(expectedFirstPoints[leader.playerId]));
    await expect(columns.nth(2)).toHaveText("1");
  }
  await groupRanking.scrollIntoViewIfNeeded();
  await expectNoHorizontalOverflow(page);
  const rankingBounds = await groupRanking.boundingBox();
  expect(rankingBounds).not.toBeNull();
  expect(rankingBounds!.x).toBeGreaterThanOrEqual(0);
  expect(rankingBounds!.x + rankingBounds!.width).toBeLessThanOrEqual(320);
  const groupRankingScreenshot = testInfo.outputPath("group-top-five-320px.png");
  await groupRanking.screenshot({ path: groupRankingScreenshot, animations: "disabled" });
  await testInfo.attach("group-top-five-320px", { path: groupRankingScreenshot, contentType: "image/png" });
  const leader = standings[0];
  await groupRankingRows.first().getByRole("link").click();
  await expect(page).toHaveURL((url) => url.pathname === "/ranking" && url.searchParams.get("org") === ORG_SLUG && url.searchParams.get("player") === leader.playerId);
  const leaderProfile = page.getByRole("link", { name: `Ver perfil de ${leader.playerName}`, exact: true });
  await expect(leaderProfile).toBeVisible();
  await expect(page.getByRole("article").filter({ has: leaderProfile }).locator("summary")).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize(originalViewport);

  const resultUrl = `/admin/matches/${matchId}/result?org=${ORG_SLUG}`;
  const resultApi = `**/api/admin/organizations/${E2E_ORGANIZATION_ID}/matches/${matchId}/result`;
  await page.goto(resultUrl);
  const otherTab = await context.newPage();
  await otherTab.goto(resultUrl);
  await expect(otherTab.locator('input[name="scoreA"]')).toHaveValue("3");
  await page.locator('textarea[name="notes"]').fill("Acta corregida sin cambiar el marcador");
  await page.route(resultApi, (route) => route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "Servicio temporalmente no disponible. Reintenta."})}), {times: 1});
  await page.getByRole("button", {name: "Guardar correccion", exact: true}).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("temporalmente");
  await expect(page.locator('textarea[name="notes"]')).toHaveValue("Acta corregida sin cambiar el marcador");
  await expect(page.locator('input[name="scoreA"]')).toHaveValue("3");
  expect(points(await standingsFor(page))).toEqual(expectedFirstPoints);
  await page.getByRole("button", {name: "Guardar correccion", exact: true}).click();
  await expect(page.getByText("Resultado guardado.", {exact: true})).toBeVisible();
  expect(points(await standingsFor(page))).toEqual(expectedFirstPoints);

  await otherTab.locator('input[name="scoreA"]').fill("0");
  const staleResponse = otherTab.waitForResponse((response) => response.url().endsWith(`/matches/${matchId}/result`) && response.request().method() === "PATCH");
  await otherTab.getByRole("button", {name: "Guardar correccion", exact: true}).click();
  expect((await staleResponse).status()).toBe(409);
  await expect(otherTab.locator("form").getByRole("alert")).toBeVisible();
  await expect(otherTab.locator('input[name="scoreA"]')).toHaveValue("0");
  expect(points(await standingsFor(page))).toEqual(expectedFirstPoints);
  await otherTab.reload();
  await otherTab.getByLabel("MVP del partido").selectOption(`player:${E2E_PLAYER_IDS[1]}`);
  await otherTab.getByRole("button", {name: "Guardar correccion", exact: true}).click();
  await expect(otherTab.getByText("Resultado guardado.", {exact: true})).toBeVisible();
  const afterMvpCorrection = await standingsFor(page);
  expect(points(afterMvpCorrection)).toEqual(expectedFirstPoints);
  expect(afterMvpCorrection.find(({ playerId }) => playerId === E2E_PLAYER_IDS[0])?.mvpCount).toBe(0);
  expect(afterMvpCorrection.find(({ playerId }) => playerId === E2E_PLAYER_IDS[1])?.mvpCount).toBe(1);
  await otherTab.close();

  await page.goto(`/admin/matches/new?repeat=${matchId}&org=${ORG_SLUG}`);
  const nextWeek = new Date(firstDate);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
  const repeatDate = nextWeek.toISOString().slice(0, 10);
  await expect(page.locator('input[name="scheduledDate"]')).toHaveValue(repeatDate);
  // A weekly repeat in late December belongs to January's season. Only the
  // historical standings always include both matches, even after a correction.
  const sameSeason = firstDate.slice(0, 4) === repeatDate.slice(0, 4);
  const expectPointsByPeriod = async (first: Record<string, number>, both: Record<string, number>) => {
    const [current, history] = await Promise.all([standingsFor(page), standingsFor(page, "all")]);
    expect(points(current)).toEqual(sameSeason ? both : first);
    expect(points(history)).toEqual(both);
    expect(current.map(({ matchesPlayed }) => matchesPlayed)).toEqual(E2E_PLAYER_IDS.map(() => sameSeason ? 2 : 1));
    expect(history.map(({ matchesPlayed }) => matchesPlayed)).toEqual(E2E_PLAYER_IDS.map(() => 2));
  };
  await expect(page.locator('select[name="modality"]')).toHaveValue("5v5");
  await expect(page.locator('input[name="playerIds"]:checked')).toHaveCount(10);
  for (const index of [0, 5]) await expect(page.locator(`input[name="goalkeeperPlayerIds"][value="${E2E_PLAYER_IDS[index]}"]`)).toBeChecked();
  await submitMatchAction(page.getByRole("button", { name: "Crear partido y generar equipos" }), "crear");
  await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
  const laterMatchId = page.url().match(/\/admin\/matches\/([^?]+)/)?.[1];
  expect(laterMatchId).not.toBe(matchId);
  await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opción" }).first(), "confirmar");
  await expectGroupPath(page, `/matches/${laterMatchId}`);
  await page.goto(`/admin/matches/${laterMatchId}/result?org=${ORG_SLUG}`);
  const laterTeams = await confirmedPlayerTeams(page);
  const expectedLaterPoints = expectedPointsAfterWin(laterTeams, "A", expectedFirstPoints);
  await page.locator('input[name="scoreA"]').fill("2");
  await page.locator('input[name="scoreB"]').fill("0");
  await page.getByRole("button", {name: "Guardar resultado y finalizar", exact: true}).click();
  await expect(page.getByText("Resultado guardado.", {exact: true})).toBeVisible();
  await expectPointsByPeriod(expectedFirstPoints, expectedLaterPoints);
  await page.goto(resultUrl);
  await page.locator('input[name="scoreA"]').fill("0");
  await page.getByRole("button", {name: "Guardar correccion", exact: true}).click();
  await expect(page.getByText("Resultado guardado.", {exact: true})).toBeVisible();
  const correctedFirstPoints = expectedPointsAfterWin(firstTeams, "B", initialPoints);
  const expectedCorrectedPoints = expectedPointsAfterWin(laterTeams, "A", correctedFirstPoints);
  await expectPointsByPeriod(correctedFirstPoints, expectedCorrectedPoints);
  await page.goto(`/matches/${laterMatchId}?org=${ORG_SLUG}`);
  await expect(page.getByRole("group", { name: "Negro 2, Blanco 0", exact: true })).toBeVisible();
});

test("ranking visible sin desborde y controles accesibles por teclado", async ({page, isMobile}, testInfo) => {
  await page.goto(`/ranking?org=${ORG_SLUG}`);
  const includeAbsent = page.getByRole("checkbox", { name: "Incluir inactivos", exact: true });
  await expect(includeAbsent).not.toBeChecked();
  await includeAbsent.focus();
  await page.keyboard.press("Space");
  await expect(includeAbsent).toBeChecked();
  const firstRow = isMobile ? page.locator("article").first() : page.locator("tbody tr").first();
  await expect(firstRow).toBeVisible();
  const box = await firstRow.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + Math.min(box!.height, 80)).toBeLessThan(page.viewportSize()!.height);
  const documentSize = await page.evaluate(() => ({width: document.documentElement.scrollWidth, viewport: window.innerWidth}));
  expect(documentSize.width).toBeLessThanOrEqual(documentSize.viewport + 1);
  const rules = page.locator("summary").filter({hasText: "Cómo se ordena el ranking"});
  await expect(rules).toBeVisible();
  await rules.focus();
  await expect(rules).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Primero se ordena por puntos de rendimiento/)).toBeVisible();
  await page.keyboard.press("Enter");
  await page.evaluate(() => window.scrollTo(0, 0));
  const screenshot = testInfo.outputPath("ranking-layout.png");
  await page.screenshot({path: screenshot, animations: "disabled"});
  await testInfo.attach("ranking-layout", {path: screenshot, contentType: "image/png"});
});
