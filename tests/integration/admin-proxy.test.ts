import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { createServerClient } = vi.hoisted(() => ({ createServerClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient }));

let proxy: typeof import("@/proxy").proxy;
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_TARGET_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL_DEV", "https://example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY_DEV", "example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_DB_SCHEMA_DEV", "app_dev");
  ({ proxy } = await import("@/proxy"));
});
afterAll(() => vi.unstubAllEnvs());

function session(level: "anonymous" | "aal1" | "aal2") {
  const user = level === "anonymous" ? null : { id: "admin", factors: [{ status: "verified" }] };
  createServerClient.mockImplementationOnce((_url, _key, { cookies }) => ({ auth: {
    async getUser() {
      if (user) cookies.setAll([{ name: "session-test", value: "renewed", options: { path: "/" } }]);
      return { data: { user } };
    },
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level } }) }
  } }));
}

const origin = "https://example.test";
describe("retorno a la pantalla del organizador", () => {
  it.each([["anonymous", "/admin/login"], ["aal1", "/admin/security"]] as const)(
    "conserva el destino de %s y descarta mensajes de otra sesión", async (level, destination) => {
      session(level);
      const target = "/admin/players?org=viernes&view=bulk&modality=5v5";
      const response = await proxy(new NextRequest(origin + target + "&error=anterior&next=https://other.test"));
      const location = new URL(response.headers.get("location")!);
      expect(location.origin + location.pathname).toBe(origin + destination);
      expect(location.searchParams.get("next")).toBe(target);
      if (level === "aal1") expect(response.cookies.get("session-test")?.value).toBe("renewed");
    }
  );

  it("pide elegir si el enlace original repetía el grupo", async () => {
    session("anonymous");
    const response = await proxy(new NextRequest(origin + "/admin/players?org=uno&org=dos"));
    expect(new URL(response.headers.get("location")!).searchParams.get("next")).toBe("/admin?view=groups");
  });
  it("al vencer la sesión durante el segundo factor permite volver a la invitación", async () => {
    session("anonymous");
    const invite = "/invite/00000000-0000-4000-8000-000000000001";
    const response = await proxy(new NextRequest(origin + "/admin/security?next=" + encodeURIComponent(invite)));
    expect(response.headers.get("location")).toBe(origin + "/admin/login?next=" + encodeURIComponent(invite));
  });

  it.each(["anonymous", "aal1"] as const)("mantiene la preferencia pública por separado con sesión %s", async (level) => {
    session(level);
    const target = "/admin?preferredOrg=viernes";
    const response = await proxy(new NextRequest(origin + target));
    expect(new URL(response.headers.get("location")!).searchParams.get("next")).toBe(target);
  });

  it("entrega la sesión renovada a la página y al navegador", async () => {
    session("aal2");
    const request = new NextRequest(origin + "/admin/players?org=viernes");
    const response = await proxy(request);
    expect(response.headers.has("location")).toBe(false);
    expect(request.cookies.get("session-test")?.value).toBe("renewed");
    expect(response.cookies.get("session-test")?.value).toBe("renewed");
  });

  it("descarta un retorno externo desde el login con sesión", async () => {
    session("aal2");
    const response = await proxy(new NextRequest(origin + "/admin/login?next=//other.test"));
    expect(response.headers.get("location")).toBe(origin + "/admin");
  });
});
