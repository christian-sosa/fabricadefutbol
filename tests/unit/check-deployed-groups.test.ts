import { describe, expect, it, vi } from "vitest";
import { checkPublicGroups } from "../../scripts/check-deployed-groups.mjs";

const revision = "a".repeat(40);
const page = (sha: string) => `<main><div data-groups-revision="${sha}"><h1>Grupos</h1></div></main>`;
const html = { "content-type": "text/html; charset=utf-8" };

describe("comprobación posterior al despliegue", () => {
  it("solo pide la página pública con GET y exige la revisión exacta", async () => {
    const send = vi.fn(async () => new Response(page(revision), { headers: html }));
    await checkPublicGroups(revision, send);
    expect(send).toHaveBeenCalledExactlyOnceWith("https://fabricadefutbol.com.ar/groups",
      expect.objectContaining({ method: "GET", redirect: "error", cache: "no-store" }));
    await expect(checkPublicGroups("https://example.org", send)).rejects.toThrow(/revisión/);
    expect(send).toHaveBeenCalledOnce();
  });

  it.each([
    [200, "text/html", page("b".repeat(40))],
    [200, "text/html", "<main>No se pudo cargar la página</main>"],
    [200, "text/plain", page(revision)],
    [302, "text/html", page(revision)],
    [503, "text/html", page(revision)]
  ] as const)("rechaza una versión vieja o una respuesta incorrecta (%i, %s, %s)", async (status, type, body) => {
    await expect(checkPublicGroups(revision, async () => new Response(body, {
      status, headers: { "content-type": type }
    }))).rejects.toThrow(/Grupos/);
  });
});
