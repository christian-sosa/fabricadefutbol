import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { exchangeCodeForSession, verifyOtp } = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn()
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { exchangeCodeForSession, verifyOtp } }) }));

import { GET as oauthCallback } from "@/app/auth/callback/route";
import { GET as emailConfirmation } from "@/app/auth/confirm/route";

const origin = "https://fabricadefutbol.com.ar";
beforeEach(() => { exchangeCodeForSession.mockResolvedValue({ error: null }); verifyOtp.mockResolvedValue({ error: null }); });

describe("authentication redirect destinations", () => {
  it.each(["/\n/evil.example", "/\r/evil.example", "/\t\\evil.example", "/admin/..//evil.example"])("keeps authenticated callback and confirmation local for %j", async (next) => {
    const callback = await oauthCallback(new NextRequest(`${origin}/auth/callback?code=test-code&next=${encodeURIComponent(next)}`));
    const confirmation = await emailConfirmation(new NextRequest(`${origin}/auth/confirm?token_hash=test-token&type=signup&next=${encodeURIComponent(next)}`));
    expect(callback.headers.get("location")).toBe(`${origin}/admin`);
    expect(confirmation.headers.get("location")).toBe(`${origin}/admin/login?confirmed=1`);
  });

  it("preserves invitation paths, query parameters and fragments after login or signup", async () => {
    const next = "/invite/fixture-token?org=la%20banda#accept";
    const callback = await oauthCallback(new NextRequest(`${origin}/auth/callback?code=test-code&next=${encodeURIComponent(next)}`));
    const confirmation = await emailConfirmation(new NextRequest(`${origin}/auth/confirm?code=test-code&next=${encodeURIComponent(next)}`));
    expect(callback.headers.get("location")).toBe(`${origin}${next}`);
    expect(confirmation.headers.get("location")).toBe(`${origin}/invite/fixture-token?org=la+banda&confirmed=1#accept`);
  });

  it("keeps recovery on reset-password regardless of the optional next destination", async () => {
    const confirmation = await emailConfirmation(new NextRequest(`${origin}/auth/confirm?token_hash=test-token&type=recovery&next=${encodeURIComponent("/\n/evil.example")}`));
    expect(confirmation.headers.get("location")).toBe(`${origin}/admin/reset-password`);
  });

  it("conserva el destino tras verificar un enlace de recuperación con token", async () => {
    const next = "/invite/00000000-0000-4000-8000-000000000001";
    const response = await emailConfirmation(new NextRequest(`${origin}/auth/confirm?type=recovery&token_hash=test&next=${encodeURIComponent(next)}`));
    expect(response.headers.get("location")).toBe(`${origin}/admin/reset-password?next=${encodeURIComponent(next)}`);
  });

  it.each([
    ["recovery", "/admin/forgot-password"],
    ["signup", "/admin/login"]
  ])("mantiene el destino para reintentar un enlace incompleto de %s", async (type, path) => {
    const next = "/admin/players?org=lunes&view=new";
    const response = await emailConfirmation(new NextRequest(`${origin}/auth/confirm?type=${type}&next=${encodeURIComponent(next)}`));
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe(path);
    expect(location.searchParams.get("next")).toBe(next);
    expect(location.searchParams.get("error")).toBeTruthy();
  });
});
