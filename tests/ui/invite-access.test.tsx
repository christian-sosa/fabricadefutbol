import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../helpers/fake-supabase";
import InvitePage from "@/app/invite/[token]/page";
import { switchInviteAccountAction } from "@/app/invite/[token]/switch-account";

const { factory } = vi.hoisted(() => ({ factory: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: factory }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: factory }));

const token = "00000000-0000-4000-8000-000000000001";
const invite = `/invite/${token}`;
const login = `/admin/login?next=${encodeURIComponent(invite)}`;
const invited = "admin@example.test";
const different = "otrousuario.con.una.direccion.muy.larga@example.test";
const page = (searchParams = {}, value = token) => InvitePage({
  params: Promise.resolve({ token: value }), searchParams: Promise.resolve(searchParams)
});

function session(email: string | null, expiresAt: string | null = null, mfa = false) {
  const { client } = createFakeSupabase({
    organizations: [{ id: "org", name: "Viernes", archived_at: null }],
    organization_invites: [{ id: "inv", organization_id: "org", email: invited, status: "pending", invite_token: token, expires_at: expiresAt }]
  });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const user = email ? { id: "account", email, factors: mfa ? [{ status: "verified" }] : [] } : null;
  const auth = {
    signOut, getUser: async () => ({ data: { user } }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1" } }) }
  };
  factory.mockReturnValue({ ...client, auth });
  return signOut;
}

describe("acceso por invitación", () => {
  beforeEach(() => { factory.mockReset(); });

  it("muestra una salida de un enlace recortado sin consultar la base", async () => {
    render(await page({}, "enlace-recortado"));
    expect(screen.getByRole("heading", { level: 1, name: "Invitación inválida" })).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin");
    expect(factory).not.toHaveBeenCalled();
  });
  it("permite salir de una invitación vencida sin volver al enlace equivocado", async () => {
    const signOut = session(different, "2020-01-01T00:00:00Z");
    render(await page());
    expect(screen.getByRole("heading", { level: 1, name: "Invitación vencida" })).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin");
    expect(signOut).not.toHaveBeenCalled();
  });
  it("vuelve para aceptar luego del login o del segundo factor", async () => {
    session(null);
    await expect(page()).rejects.toMatchObject({ digest: expect.stringContaining(`;${login};`) });
    session(invited, null, true);
    await expect(page()).rejects.toMatchObject({ digest: expect.stringContaining(`;/admin/security?next=${encodeURIComponent(invite)};`) });
    session(invited);
    render(await page());
    expect(screen.getByRole("heading", { level: 1, name: "Aceptar acceso a Viernes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aceptar invitación" })).toBeInTheDocument();
  });
  it("solo cierra la sesión local tras confirmar el cambio de cuenta y conserva la invitación", async () => {
    const signOut = session(different, null, true);
    const { unmount } = render(await page());
    const link = screen.getByRole("link", { name: "Cambiar de cuenta" });
    expect(screen.getByText(different)).toBeInTheDocument();
    const url = new URL(link.getAttribute("href")!, window.location.origin);
    expect(url.pathname).toBe(invite);
    unmount();
    render(await page(Object.fromEntries(url.searchParams)));
    expect(signOut).not.toHaveBeenCalled();
    const form = screen.getByRole("button", { name: "Cerrar sesión e ingresar con otra cuenta" }).closest("form")!;
    await expect(switchInviteAccountAction(new FormData(form))).rejects.toMatchObject({ digest: expect.stringContaining(`;${login};`) });
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
  it("no cierra la sesión de una cuenta que cambió en otra pestaña", async () => {
    const signOut = session(different);
    const form = new FormData();
    form.set("token", token);
    form.set("accountId", "previous-account");
    await expect(switchInviteAccountAction(form)).rejects.toMatchObject({ digest: expect.stringContaining(`;${invite};`) });
    expect(signOut).not.toHaveBeenCalled();
  });
  it("permite reintentar si el proveedor no pudo cerrar la sesión", async () => {
    const signOut = session(different);
    signOut.mockRejectedValueOnce(new Error("network"));
    const { unmount } = render(await page({ switch: "confirm" }));
    const form = screen.getByRole("button", { name: "Cerrar sesión e ingresar con otra cuenta" }).closest("form")!;
    await expect(switchInviteAccountAction(new FormData(form))).rejects.toMatchObject({
      digest: expect.stringContaining(`;${invite}?switch=retry;`)
    });
    unmount();
    render(await page({ switch: "retry" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos cerrar la sesión");
    expect(screen.getByRole("button", { name: "Cerrar sesión e ingresar con otra cuenta" })).toBeEnabled();
  });
});
