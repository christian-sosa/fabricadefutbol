import { expect, test, type Locator, type Page } from "@playwright/test";
import path from "node:path";

import { getCurrentMatchDateInput } from "../../src/lib/match-datetime";
import { E2E_ORGANIZATION_ID, E2E_PLAYER_IDS } from "./test-data";
import { submitMatchAction } from "./match-action";

const ORG_SLUG = process.env.E2E_ORG_SLUG ?? "e2e-fabrica";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;

test.describe.configure({ mode: "serial" });

async function expectNoHorizontalOverflow(page: Page) {
  const size = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(size.width).toBeLessThanOrEqual(size.viewport + 1);
}

async function login(page: Page) {
  await page.goto(`/admin/login?next=${encodeURIComponent(`/admin?org=${ORG_SLUG}`)}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Ingresar con email", exact: true }) });
  await form.getByLabel("Email", { exact: true }).fill(ADMIN_EMAIL);
  await form.getByLabel("Contraseña", { exact: true }).fill(ADMIN_PASSWORD);
  await form.getByRole("button", { name: "Ingresar con email", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin" && url.searchParams.get("org") === ORG_SLUG);
}

async function currentPoints(page: Page) {
  const response = await page.request.get(`/api/organizations/${E2E_ORGANIZATION_ID}/standings?season=current`);
  expect(response.ok()).toBe(true);
  const { standings } = await response.json() as { standings: Array<{ playerId: string; currentRating: number; mvpCount: number }> };
  return standings.map(({ playerId, currentRating, mvpCount }) => ({ playerId, currentRating, mvpCount }))
    .sort((a, b) => a.playerId.localeCompare(b.playerId));
}

async function saveAndCheckRoster(page: Page, preferred: string, secondary: string) {
  const previous = new URL(page.url()).searchParams.get("refresh");
  await page.getByRole("button", { name: "Guardar toda la planilla", exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.has("success") && url.searchParams.get("refresh") !== previous);
  await expect(page.getByRole("status").filter({ hasText: "Se guardaron todos los cambios de la planilla." })).toBeVisible();
  await expect(page.getByText("La planilla está guardada.", { exact: true })).toBeVisible();
  const editor = page.locator(`[data-roster-player="${E2E_PLAYER_IDS[0]}"]`);
  await expect(editor.locator('select[name="preferredPosition"]')).toHaveValue(preferred);
  await expect(editor.locator('select[name="secondaryPosition"]')).toHaveValue(secondary);
  // Una pestaña nueva comparte la sesión, pero no el borrador local de la planilla.
  const reader = await page.context().newPage();
  try {
    await reader.goto(`/admin/players?org=${ORG_SLUG}&view=edit`);
    const row = reader.locator(`[data-roster-player="${E2E_PLAYER_IDS[0]}"]`);
    await expect(row.locator('select[name="preferredPosition"]')).toHaveValue(preferred);
    await expect(row.locator('select[name="secondaryPosition"]')).toHaveValue(secondary);
  } finally {
    await reader.close();
  }
}

test("guarda posiciones opcionales en la planilla sin cambiar puntos a 320px", async ({ page }) => {
  await login(page);
  const pointsBefore = await currentPoints(page);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`/admin/players?org=${ORG_SLUG}&view=edit`);
  const row = page.locator(`[data-roster-player="${E2E_PLAYER_IDS[0]}"]`);
  await expect(row.locator('select[name="secondaryPosition"]')).toBeDisabled();
  await row.locator('select[name="preferredPosition"]').selectOption("DEF");
  await expect(row.locator('select[name="secondaryPosition"] option[value="DEF"]')).toHaveAttribute("disabled", "");
  await row.locator('select[name="secondaryPosition"]').selectOption("MID");
  await row.locator('select[name="preferredPosition"]').selectOption("MID");
  await expect(row.locator('select[name="secondaryPosition"]')).toHaveValue("");
  await row.locator('select[name="preferredPosition"]').selectOption("DEF");
  await row.locator('select[name="secondaryPosition"]').selectOption("MID");
  await saveAndCheckRoster(page, "DEF", "MID");
  await expectNoHorizontalOverflow(page);
  expect(await currentPoints(page)).toEqual(pointsBefore);
  await row.locator('select[name="secondaryPosition"]').selectOption("");
  await row.locator('select[name="preferredPosition"]').selectOption("");
  await saveAndCheckRoster(page, "", "");
  expect(await currentPoints(page)).toEqual(pointsBefore);
});

async function placeTeamPlayers(region: Locator, teamLabel: string, expectedPlayers: number, automaticallyFilled = false) {
  const pitch = region.getByRole("group", { name: `Cancha de ${teamLabel}`, exact: true });
  const emptySlots = pitch.getByRole("button", { name: /: Elegir jugador$/ });
  await expect(emptySlots).toHaveCount(automaticallyFilled ? 0 : expectedPlayers - 1);
  await expect(pitch.getByRole("button", { name: /^Arco: E2E Jugador / })).toHaveCount(1);

  for (let index = 0; index < (automaticallyFilled ? 0 : expectedPlayers - 1); index += 1) {
    const empty = emptySlots.first();
    const position = (await empty.getAttribute("aria-label"))!.replace(": Elegir jugador", "");
    await empty.click();
    const available = region.locator('[data-formation-candidate]').first();
    const playerName = (await available.getAttribute("aria-label"))!;
    await available.click();
    await expect(pitch.getByRole("button", { name: `${position}: ${playerName}`, exact: true })).toBeVisible();
  }

  await expect(emptySlots).toHaveCount(0);
  await expect(pitch.getByRole("button")).toHaveCount(expectedPlayers);
  const bounds = await pitch.evaluate((element) => {
    const pitchRect = element.getBoundingClientRect();
    return [...element.querySelectorAll("button")].map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        width: rect.width, height: rect.height,
        withinPitch: rect.left >= pitchRect.left - 1 && rect.right <= pitchRect.right + 1
      };
    });
  });
  for (const slot of bounds) {
    expect(slot.width).toBeGreaterThanOrEqual(44);
    expect(slot.height).toBeGreaterThanOrEqual(44);
    expect(slot.withinPitch).toBe(true);
  }
  return pitch.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
}

for (const scenario of [
  { modality: "5v5", size: 5, guests: 0, schemeA: "2-2", schemeB: "1-2-1" },
  { modality: "6v6", size: 6, guests: 2, schemeA: "2-2-1", schemeB: "1-3-1" },
  { modality: "7v7", size: 7, guests: 4, schemeA: "2-3-1", schemeB: "3-1-2" },
  { modality: "9v9", size: 9, guests: 8, schemeA: "4-2-2", schemeB: "2-4-2" },
  { modality: "10v10", size: 10, guests: 10, schemeA: "3-3-3", schemeB: "4-4-1" },
  { modality: "11v11", size: 11, guests: 12, schemeA: "3-5-2", schemeB: "4-2-3-1" }
]) {
  test(`${scenario.modality}: oculta niveles, arma las canchas y comparte una formación persistente a 320px`, async ({ page, browser }, testInfo) => {
    test.setTimeout(240_000);
    const originalViewport = page.viewportSize()!;
    await login(page);
    const pointsBefore = await currentPoints(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(`/admin/matches/new?org=${ORG_SLUG}`);
    await page.locator('input[name="scheduledDate"]').fill(getCurrentMatchDateInput());
    await page.locator('input[name="scheduledTime"]').fill("20:15");
    await page.getByRole("combobox", { name: "Modalidad", exact: true }).selectOption(scenario.modality);

    const names: string[] = [];
    for (const playerId of E2E_PLAYER_IDS) {
      const checkbox = page.locator(`input[name="playerIds"][value="${playerId}"]`);
      names.push((await checkbox.getAttribute("aria-label"))!.replace(/^Juega /, ""));
      await checkbox.check();
    }
    for (const playerId of [E2E_PLAYER_IDS[0], E2E_PLAYER_IDS[5]]) {
      await page.locator(`input[name="goalkeeperPlayerIds"][value="${playerId}"]`).check();
    }
    for (let index = 0; index < scenario.guests; index += 1) {
      const name = index === 0 ? `E2E ${scenario.modality} Invitado con nombre extenso para pantalla chica` : `E2E ${scenario.modality} Invitado ${index + 1}`;
      names.push(name);
      await page.getByRole("button", { name: "Agregar invitado", exact: true }).click();
      await page.getByRole("textbox", { name: `Nombre del invitado ${index + 1}`, exact: true }).fill(name);
      await page.getByRole("combobox", { name: `Nivel de ${name}`, exact: true }).selectOption(String(index % 7 + 1));
    }
    await submitMatchAction(page.getByRole("button", { name: "Crear partido y generar equipos", exact: true }), "crear");
    await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
    const matchId = new URL(page.url()).pathname.split("/").at(-1)!;
    const main = page.getByRole("main");
    await expect(main.getByText(/Nivel \d/).first()).toBeVisible();
    await page.getByRole("button", { name: "Ocultar niveles", exact: true }).click();
    await expect(main.getByText(/Nivel \d|Viene bien|Viene mal/)).toHaveCount(0);
    await expect(main.getByText(/Parejo perfecto|Muy parejo|Buen balance|Balance ajustado|Para revisar|Sin ventaja clara|inclina para|ventaja para|m[aá]s fuerte/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mostrar niveles", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expectNoHorizontalOverflow(page);

    const teamA = `Azules ${scenario.modality}`;
    const teamB = `Rojos ${scenario.modality}`;
    await page.getByText("Personalizar nombres (opcional)", { exact: true }).first().click();
    await page.getByLabel("Nombre del primer equipo", { exact: true }).first().fill(teamA);
    await page.getByLabel("Nombre del segundo equipo", { exact: true }).first().fill(teamB);
    await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opción", exact: true }).first(), "confirmar");
    await expect(page).toHaveURL((url) => url.pathname === `/matches/${matchId}` && url.searchParams.get("org") === ORG_SLUG);
    await expect(page.getByRole("heading", { name: "Equipos confirmados", exact: true }).locator("..").getByRole("listitem")).toHaveCount(scenario.size * 2);
    await expect(page.getByRole("link", { name: "Cambiar convocados", exact: true }))
      .toHaveAttribute("href", `/admin/matches/${matchId}/lineup?org=${ORG_SLUG}`);
    const editFormation = page.getByRole("link", { name: "Armar formación", exact: true });
    await expect(editFormation).toHaveAttribute("href", `/admin/matches/${matchId}?org=${ORG_SLUG}#formaciones`);
    await editFormation.click();
    await expect(page).toHaveURL((url) => url.pathname === `/admin/matches/${matchId}` && url.searchParams.get("org") === ORG_SLUG);
    await expect(page.getByRole("heading", { name: "Formaciones en cancha", exact: true })).toBeVisible();
    const automaticallyFilled = scenario.size >= 9;
    if (automaticallyFilled) await expect(page.getByRole("button", { name: "Guardar formaciones", exact: true })).toBeEnabled();
    else {
      const save = page.getByRole("button", { name: "Guardar formaciones", exact: true });
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Completar puestos libres", exact: true }).click();
      await expect(save).toBeEnabled();
      await page.getByRole("button", { name: "Deshacer último cambio", exact: true }).click();
      await expect(save).toBeDisabled();
    }
    await page.getByRole("combobox", { name: `Esquema de ${teamA}`, exact: true }).selectOption(scenario.schemeA);
    await page.getByRole("combobox", { name: `Esquema de ${teamB}`, exact: true }).selectOption(scenario.schemeB);

    const regionA = page.getByRole("region", { name: `Formación de ${teamA}`, exact: true });
    const regionB = page.getByRole("region", { name: `Formación de ${teamB}`, exact: true });
    let positionsA = await placeTeamPlayers(regionA, teamA, scenario.size, automaticallyFilled);
    const positionsB = await placeTeamPlayers(regionB, teamB, scenario.size, automaticallyFilled);
    if (automaticallyFilled) {
      const pitch = regionA.getByRole("group", { name: `Cancha de ${teamA}`, exact: true });
      const firstLabel = positionsA[1]!;
      const secondLabel = positionsA[2]!;
      const firstPosition = firstLabel.slice(0, firstLabel.indexOf(": "));
      const secondPosition = secondLabel.slice(0, secondLabel.indexOf(": "));
      const firstName = firstLabel.slice(firstLabel.indexOf(": ") + 2);
      const secondName = secondLabel.slice(secondLabel.indexOf(": ") + 2);
      await pitch.getByRole("button", { name: firstLabel, exact: true }).click();
      await regionA.getByRole("button", { name: secondName, exact: true }).click();
      await expect(pitch.getByRole("button", { name: `${firstPosition}: ${secondName}`, exact: true })).toBeVisible();
      await expect(pitch.getByRole("button", { name: `${secondPosition}: ${firstName}`, exact: true })).toBeVisible();
      await expect(pitch.getByRole("button", { name: /: Elegir jugador$/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Guardar formaciones", exact: true })).toBeEnabled();
      await page.getByRole("button", { name: "Deshacer último cambio", exact: true }).click();
      await expect(pitch.getByRole("button", { name: firstLabel, exact: true })).toBeVisible();
      await expect(pitch.getByRole("button", { name: secondLabel, exact: true })).toBeVisible();
      await pitch.getByRole("button", { name: firstLabel, exact: true }).click();
      await regionA.getByRole("button", { name: secondName, exact: true }).click();
      positionsA = await pitch.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
    }
    await expectNoHorizontalOverflow(page);
    await submitMatchAction(page.getByRole("button", { name: "Guardar formaciones", exact: true }), "guardar formación");
    await expect(page.getByRole("status").filter({ hasText: "Formaciones guardadas. El enlace compartido ya muestra las canchas." })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("combobox", { name: `Esquema de ${teamA}`, exact: true })).toHaveValue(scenario.schemeA);
    await expect(page.getByRole("combobox", { name: `Esquema de ${teamB}`, exact: true })).toHaveValue(scenario.schemeB);
    await expect.poll(() => regionA.getByRole("group").getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")))).toEqual(positionsA);
    await expect.poll(() => regionB.getByRole("group").getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")))).toEqual(positionsB);

    // Capture the real share destination without opening WhatsApp or sending a message.
    await page.evaluate(() => {
      window.open = (url) => {
        document.documentElement.dataset.e2eSharedUrl = String(url);
        return null;
      };
    });
    await page.getByRole("button", { name: "Compartir en WhatsApp", exact: true }).click();
    const shareTarget = new URL((await page.locator("html").getAttribute("data-e2e-shared-url"))!);
    const message = shareTarget.searchParams.get("text")!;
    expect(message).toContain(`${teamA} vs ${teamB}`);
    const sharedUrl = new URL(message.trim().split("\n").at(-1)!);
    expect(sharedUrl.origin).toBe(new URL(page.url()).origin);
    expect(sharedUrl.pathname).toBe(`/matches/${matchId}`);
    expect(sharedUrl.searchParams.get("org")).toBe(ORG_SLUG);

    const publicContext = await browser.newContext({ viewport: { width: 320, height: 900 } });
    try {
      const publicPage = await publicContext.newPage();
      await publicPage.goto(sharedUrl.toString());
      const publicTeams = publicPage.getByRole("heading", { name: "Equipos confirmados", exact: true }).locator("..");
      await expect(publicTeams.getByRole("group", { name: /^Cancha de / })).toHaveCount(2);
      await expect(publicTeams.getByRole("list")).toHaveCount(0);
      await expect(publicPage.getByRole("link", { name: /^(Cambiar convocados|Armar formación|Editar formación)$/ })).toHaveCount(0);
      await expect(publicTeams.getByRole("img")).toHaveCount(scenario.size * 2);
      await expect(publicTeams.getByText(/Nivel \d|Viene bien|Viene mal/)).toHaveCount(0);
      await expect(publicTeams.locator("svg text, svg tspan")).toHaveCount(0);
      for (const name of names) await expect(publicTeams.getByText(name, { exact: true })).toBeVisible();
      const publicPositionsA = publicTeams.getByRole("group", { name: `Cancha de ${teamA}`, exact: true });
      const publicPositionsB = publicTeams.getByRole("group", { name: `Cancha de ${teamB}`, exact: true });
      expect(await publicPositionsA.getByRole("img").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("aria-label")))).toEqual(positionsA);
      expect(await publicPositionsB.getByRole("img").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("aria-label")))).toEqual(positionsB);
      await expectNoHorizontalOverflow(publicPage);
      await publicPositionsA.scrollIntoViewIfNeeded();
      await expect.poll(() => publicPositionsA.evaluate((pitch) => {
        const bounds = pitch.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
      })).toBe(true);
      const screenshot = testInfo.outputPath(`${scenario.modality}-cancha-320px.png`);
      await publicPositionsA.screenshot({ path: screenshot, animations: "disabled" });
      await testInfo.attach(`${scenario.modality}-cancha-320px`, { path: screenshot, contentType: "image/png" });
      if (scenario.modality === "5v5" || scenario.modality === "11v11") {
        // Compare the pitch, shirts and slot geometry across Windows and Linux.
        // Names are asserted above; fixed transparent name boxes remove platform
        // font rasterization from the visual oracle without masking the players.
        await expect(publicPositionsA).toHaveScreenshot(`${scenario.modality}-pitch-320px.png`, {
          animations: "disabled", scale: "css", threshold: 0.15, maxDiffPixels: 32,
          stylePath: path.resolve("tests/e2e/visual-pitch.css")
        });
      }
      await publicPage.setViewportSize(originalViewport);
      await publicPage.reload();
      await expect(publicTeams.getByRole("group", { name: /^Cancha de / })).toHaveCount(2);
      await expectNoHorizontalOverflow(publicPage);

      await page.getByRole("button", { name: "Mostrar lista en el enlace", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "El enlace vuelve a mostrar la lista de equipos." })).toBeVisible();
      await publicPage.reload();
      await expect(publicTeams.getByRole("group", { name: /^Cancha de / })).toHaveCount(0);
      await expect(publicTeams.getByRole("listitem")).toHaveCount(scenario.size * 2);
    } finally {
      await publicContext.close();
    }

    expect(await currentPoints(page)).toEqual(pointsBefore);
    // Only delete the unplayed match created by this case; leave the shared roster and historical fixtures intact.
    const [confirmation] = await Promise.all([
      page.waitForEvent("dialog", { timeout: 10_000 }).then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        return message;
      }),
      page.getByRole("button", { name: "Borrar partido", exact: true }).click()
    ]);
    expect(confirmation).toContain("El enlace compartido dejará de funcionar");
    await expect(page).toHaveURL((url) => url.pathname === "/admin" && url.searchParams.get("org") === ORG_SLUG);
  });
}
