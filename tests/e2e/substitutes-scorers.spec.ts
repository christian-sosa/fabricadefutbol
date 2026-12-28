import { expect, test, type Page } from "@playwright/test";
import { getCurrentMatchDateInput } from "../../src/lib/match-datetime";
import { E2E_ORGANIZATION_ID, E2E_PLAYER_IDS } from "./test-data";
import { submitMatchAction } from "./match-action";

const org = process.env.E2E_ORG_SLUG ?? "e2e-fabrica";
async function points(page: Page) {
  const response = await page.request.get(`/api/organizations/${E2E_ORGANIZATION_ID}/standings?season=current`);
  expect(response.ok()).toBe(true);
  const body = await response.json() as { standings: Array<{ playerId: string; currentRating: number }> };
  return body.standings.find((player) => player.playerId === E2E_PLAYER_IDS[9])!.currentRating;
}

test("F9: suplentes, puntos y goleadores privados persisten y se pueden corregir", async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000);
  await page.goto(`/admin/login?next=${encodeURIComponent(`/admin?org=${org}`)}`);
  const login = page.locator("form").filter({ has: page.getByRole("button", { name: "Ingresar con email", exact: true }) });
  await login.getByLabel("Email", { exact: true }).fill(process.env.E2E_ADMIN_EMAIL!);
  await login.getByLabel("Contraseña", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await login.getByRole("button", { name: "Ingresar con email", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin" && url.searchParams.get("org") === org);
  await expect(page.getByRole("heading", { name: "Organizá el próximo encuentro", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("admin-dashboard.png"), fullPage: true });
  await page.goto("/admin?view=groups");
  await expect(page.getByRole("searchbox", { name: "Buscar entre tus grupos" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("admin-groups.png"), fullPage: true });
  const before = await points(page);
  await page.goto(`/admin/matches/new?org=${org}`);
  await page.locator('input[name="scheduledDate"]').fill(getCurrentMatchDateInput());
  await page.locator('input[name="scheduledTime"]').fill("21:00");
  await page.getByRole("combobox", { name: "Modalidad", exact: true }).selectOption("9v9");
  for (const id of E2E_PLAYER_IDS) await page.locator(`input[name="playerIds"][value="${id}"]`).check();
  const substituteName = (await page.locator(`input[name="playerIds"][value="${E2E_PLAYER_IDS[9]}"]`).getAttribute("aria-label"))!.replace(/^Juega /, "");
  for (let index = 1; index <= 10; index++) {
    await page.getByRole("button", { name: "Agregar invitado", exact: true }).click();
    await page.getByRole("textbox", { name: `Nombre del invitado ${index}`, exact: true }).fill(`E2E Suplentes Invitado ${index}`);
    await page.getByRole("combobox", { name: `Nivel de E2E Suplentes Invitado ${index}`, exact: true }).selectOption("3");
  }
  await expect(page.getByRole("region", { name: "Elegí los suplentes" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: `Rol de ${substituteName}`, exact: true })).toHaveValue("starter");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("new-match-substitute-picker.png"), fullPage: true });
  await page.getByRole("combobox", { name: `Rol de ${substituteName}`, exact: true }).selectOption("A");
  await page.getByRole("combobox", { name: "Rol de E2E Suplentes Invitado 10", exact: true }).selectOption("substitute");
  await submitMatchAction(page.getByRole("button", { name: "Crear partido y generar equipos", exact: true }), "crear");
  await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
  const matchId = new URL(page.url()).pathname.split("/").at(-1)!;
  await expect(page.getByRole("heading", { name: "Banco de suplentes", exact: true })).toBeVisible();
  await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opcion", exact: true }).first(), "confirmar");
  await expect(page).toHaveURL((url) => url.pathname === `/matches/${matchId}`);
  await page.goto(`/admin/matches/${matchId}/result?org=${org}`);
  await page.getByRole("combobox", { name: "Equipo de E2E Suplentes Invitado 10", exact: true }).selectOption("B");
  await page.locator('input[name="scoreA"]').fill("2");
  await page.locator('input[name="scoreB"]').fill("1");
  await page.locator("summary").filter({ hasText: /^Goleadores/ }).click();
  await page.getByRole("spinbutton", { name: `Goles de ${substituteName}`, exact: true }).fill("1");
  await page.getByRole("spinbutton", { name: "Goles de E2E Suplentes Invitado 10", exact: true }).fill("1");
  await page.screenshot({ path: testInfo.outputPath("result-substitutes-scorers.png"), fullPage: true });
  const [save] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === "PATCH" &&
      new URL(response.url()).pathname === `/api/admin/organizations/${E2E_ORGANIZATION_ID}/matches/${matchId}/result`,
    { timeout: 30_000 }),
    page.getByRole("button", { name: "Guardar resultado y finalizar", exact: true }).click()
  ]);
  expect(save.ok()).toBe(true);
  expect(await save.json()).toMatchObject({ success: true, matchId, firstFinished: true });
  await expect(page).toHaveURL((url) => url.pathname === "/admin/matches" && url.searchParams.has("success"));
  expect(await points(page)).toBe(before + 10);

  await page.goto(`/admin/matches/${matchId}/result?org=${org}`);
  await expect(page.getByRole("spinbutton", { name: `Goles de ${substituteName}`, exact: true })).toHaveValue("1");
  await expect(page.getByRole("combobox", { name: "Equipo de E2E Suplentes Invitado 10", exact: true })).toHaveValue("B");
  await page.getByRole("spinbutton", { name: `Goles de ${substituteName}`, exact: true }).fill("2");
  await page.getByRole("button", { name: "Guardar correccion", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/matches" && url.searchParams.has("success"));
  expect(await points(page)).toBe(before + 10);
  await page.goto(`/admin/scorers?org=${org}`);
  await expect(page.getByRole("heading", { name: "Goleadores históricos" })).toBeVisible();
  const scorer = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `${substituteName} 1 partido computado`, exact: true }) });
  await expect(scorer.getByRole("cell", { name: "2 goles", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver acta", exact: true })).toHaveCount(0);

  // Un resultado sin autores no suma partidos; al corregirlo a 0–0 sí cuenta.
  await page.goto(`/admin/matches/new?org=${org}`);
  await page.locator('input[name="scheduledDate"]').fill(getCurrentMatchDateInput());
  await page.locator('input[name="scheduledTime"]').fill("22:00");
  await page.getByRole("combobox", { name: "Modalidad", exact: true }).selectOption("9v9");
  for (const id of E2E_PLAYER_IDS) await page.locator(`input[name="playerIds"][value="${id}"]`).check();
  for (let index = 1; index <= 8; index++) {
    await page.getByRole("button", { name: "Agregar invitado", exact: true }).click();
    await page.getByRole("textbox", { name: `Nombre del invitado ${index}`, exact: true }).fill(`E2E Historial Invitado ${index}`);
    await page.getByRole("combobox", { name: `Nivel de E2E Historial Invitado ${index}`, exact: true }).selectOption("3");
  }
  await submitMatchAction(page.getByRole("button", { name: "Crear partido y generar equipos", exact: true }), "crear");
  await expect(page).toHaveURL((url) => /^\/admin\/matches\/[0-9a-f-]{36}$/.test(url.pathname));
  const unrecordedMatchId = new URL(page.url()).pathname.split("/").at(-1)!;
  await submitMatchAction(page.getByRole("button", { name: "Confirmar esta opcion", exact: true }).first(), "confirmar");
  await expect(page).toHaveURL((url) => url.pathname === `/matches/${unrecordedMatchId}`);
  await page.goto(`/admin/matches/${unrecordedMatchId}/result?org=${org}`);
  await page.locator('input[name="scoreA"]').fill("1");
  await page.locator('input[name="scoreB"]').fill("0");
  await page.getByRole("button", { name: "Guardar resultado y finalizar", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/matches" && url.searchParams.has("success"));
  await page.goto(`/admin/scorers?org=${org}`);
  await expect(scorer.getByRole("cell", { name: "2 goles", exact: true })).toBeVisible();

  await page.goto(`/admin/matches/${unrecordedMatchId}/result?org=${org}`);
  await page.locator('input[name="scoreA"]').fill("0");
  await page.getByRole("button", { name: "Guardar correccion", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/matches" && url.searchParams.has("success"));
  await page.goto(`/admin/scorers?org=${org}`);
  const scorerWithDraw = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `${substituteName} 2 partidos computados`, exact: true }) });
  await expect(scorerWithDraw.getByRole("cell", { name: "2 goles", exact: true })).toBeVisible();
  await expect(page.getByText(/Los empates 0–0 también cuentan/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("scorers-history.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  const anonymous = await browser.newContext();
  try {
    const publicPage = await anonymous.newPage();
    await publicPage.goto(`${new URL(page.url()).origin}/matches/${matchId}?org=${org}`);
    await expect(publicPage.getByRole("heading", { name: "Goleadores históricos" })).toHaveCount(0);
    await expect(publicPage.getByText("2 goles", { exact: true })).toHaveCount(0);
    await publicPage.goto(`${new URL(page.url()).origin}/admin/scorers?org=${org}`);
    await expect(publicPage).toHaveURL((url) => url.pathname === "/admin/login");
  } finally { await anonymous.close(); }
});
