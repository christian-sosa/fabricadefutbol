import { expect, type Locator } from "@playwright/test";

// El POST puede esperar a la base de desarrollo. Después de la respuesta,
// cada escenario sigue comprobando la pantalla y los datos con sus plazos habituales.
export async function submitMatchAction(button: Locator, action: "crear" | "confirmar" | "guardar formación") {
  const page = button.page();
  const target = new URL(page.url());
  if (action === "crear") expect(target.pathname).toBe("/admin/matches/new");
  const start = Date.now();
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const request = candidate.request();
      if (request.method() !== "POST" || request.frame() !== page.mainFrame()) return false;
      const url = new URL(candidate.url());
      return url.origin === target.origin && url.pathname === target.pathname;
    }, { timeout: 30_000 }),
    button.click()
  ]);
  const elapsed = Date.now() - start;
  if (elapsed >= 10_000) console.warn(`Acción lenta al ${action}: ${elapsed} ms, HTTP ${response.status()}`);
  expect(response.status(), `Respuesta al ${action}`).toBeLessThan(400);
}
