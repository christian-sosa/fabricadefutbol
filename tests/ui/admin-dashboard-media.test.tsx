import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AdminDashboardPage from "@/app/admin/(panel)/page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams("org=viernes"),
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }
}));
vi.mock("@/app/admin/(panel)/actions", () => ({
  archiveOrganizationAction: vi.fn(), restoreOrganizationAction: vi.fn(), deleteOrganizationAction: vi.fn()
}));
vi.mock("@/app/admin/(panel)/form-actions", () => ({
  createOrganizationFormAction: vi.fn(), setOrganizationListedFormAction: vi.fn(), uploadOrganizationImageFormAction: vi.fn()
}));
const { groups, friday } = vi.hoisted(() => {
  const friday = { id: "group-1", name: "Los viernes", slug: "viernes", is_public: true, created_at: "2026-01-01" };
  return { groups: vi.fn(() => [friday]), friday };
});
vi.mock("@/lib/auth/admin", () => ({
  getAdminOrganizationContext: async () => ({
    admin: { userId: "admin-1", displayName: "Ana", email: "ana@example.test", isSuperAdmin: false },
    organizations: groups()
  }),
  getAdminOrganizationCreationAccess: async () => ({ canCreateOrganization: false }),
  getArchivedAdminOrganizations: async () => [],
  getOrganizationWriteAccess: async () => ({ canWrite: true })
}));
const dashboard = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queries/admin", () => ({ getAdminDashboardData: dashboard }));
vi.mock("@/lib/queries/public", () => ({ getOrganizationSeasons: async () => [] }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ rpc: async () => ({ error: null }) })
}));

const base = { playersCount: 10, draftsCount: 0, confirmedCount: 0, finishedCount: 1,
  pendingResultsCount: 0, draftMatch: null, pendingResult: null, nextMatch: null, repeatMatch: null, latestMatches: [] };
describe("próximo paso en el panel", () => {
  it("abre el grupo público preferido si está entre los que administra", async () => {
    groups.mockReturnValueOnce([friday, { ...friday, id: "group-2", slug: "lunes", name: "Lunes" }]);
    await expect(AdminDashboardPage({ searchParams: Promise.resolve({ preferredOrg: "lunes" }) }))
      .rejects.toThrow("REDIRECT:/admin?org=lunes");
  });

  it("ignora la preferencia ajena al crear el primer grupo, pero advierte si el enlace protegido es inválido", async () => {
    groups.mockReturnValueOnce([]);
    const { unmount } = render(await AdminDashboardPage({ searchParams: Promise.resolve({ preferredOrg: "ajeno" }) }));
    expect(screen.getByRole("heading", { name: "Creá tu primer grupo" })).toBeInTheDocument();
    expect(screen.queryByText(/El grupo no está disponible/)).toBeNull();
    unmount();
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ preferredOrg: "viernes", org: "ajeno" }) }));
    expect(screen.getByText(/El grupo no está disponible/)).toBeInTheDocument();
  });

  it("permite completar el primer 5 vs 5 con invitados y conserva el formato al ir a jugadores", async () => {
    dashboard.mockResolvedValueOnce({ ...base, playersCount: 9, finishedCount: 0 });
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ org: "viernes", modality: "5v5" }) }));
    expect(screen.getByRole("link", { name: /Continuar: cargar jugadores/ })).toHaveAttribute("href", "/admin/players?view=new&modality=5v5&org=viernes");
    expect(screen.getByRole("link", { name: /con invitados/ })).toHaveAttribute("href", "/admin/matches/new?modality=5v5&org=viernes");
  });

  it("prioriza el resultado pendiente aunque ya haya un partido finalizado y otro confirmado", async () => {
    const match = { id: "pendiente", status: "confirmed", scheduled_at: "2026-01-01T20:00:00Z", modality: "5v5" };
    dashboard.mockResolvedValueOnce({ ...base, pendingResult: match, nextMatch: { ...match, id: "futuro" }, repeatMatch: { ...match, id: "anterior" } });
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ org: "viernes" }) }));
    expect(screen.getByRole("link", { name: "Cargar resultado" })).toHaveAttribute("href", "/admin/matches/pendiente/result?org=viernes");
    expect(screen.queryByRole("link", { name: "Repetir último partido" })).not.toBeInTheDocument();
  });

  it.each([
    ["nextMatch", "Ver y compartir equipos", "/admin/matches/elegido?org=viernes"],
    ["draftMatch", "Retomar borrador", "/admin/matches/elegido?org=viernes"],
    ["repeatMatch", "Repetir último partido", "/admin/matches/new?repeat=elegido&org=viernes"]
  ])("ofrece la acción específica de %s en lugar de repetir una fecha futura", async (field, label, href) => {
    const match = { id: "elegido", status: "finished", scheduled_at: "2026-01-01T20:00:00Z", modality: "5v5" };
    dashboard.mockResolvedValueOnce({ ...base, repeatMatch: { ...match, id: "anterior" }, [field]: match });
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ org: "viernes" }) }));
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    if (field !== "repeatMatch") expect(screen.queryByRole("link", { name: "Repetir último partido" })).toBeNull();
  });

  it("sin una fecha anterior repetible no ofrece repetir", async () => {
    dashboard.mockResolvedValueOnce({ ...base, repeatMatch: null });
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ org: "viernes" }) }));
    expect(screen.queryByRole("link", { name: "Repetir último partido" })).toBeNull();
  });
});

describe("portada del grupo en el panel", () => {
  it("muestra la portada al abrir personalización y reserva la carga para Cambiar imagen", async () => {
    const user = userEvent.setup();
    dashboard.mockResolvedValueOnce(base);
    render(await AdminDashboardPage({ searchParams: Promise.resolve({ org: "viernes" }) }));

    const preview = screen.getByAltText("Imagen de Los viernes");
    const input = screen.getByLabelText("Foto de portada");
    const save = screen.getByRole("button", { name: "Guardar imagen" });
    expect(preview).not.toBeVisible();
    expect(input).not.toBeVisible();

    await user.click(screen.getByText("Personalizar foto de portada"));
    expect(preview).toBeVisible();
    expect(preview).toHaveAttribute("src", "/api/organization-image/group-1");
    expect(screen.getByText("Identidad publica")).toBeVisible();
    expect(input).not.toBeVisible();
    expect(save).not.toBeVisible();

    await user.click(screen.getByText("Cambiar imagen"));
    expect(input).toBeVisible();
    expect(save).toBeVisible();
    expect(preview).toBeVisible();
    expect(new FormData(save.closest("form")!).get("organizationId")).toBe("group-1");

    await user.click(screen.getByText("Cambiar imagen"));
    expect(input).not.toBeVisible();
    expect(save).not.toBeVisible();
    expect(preview).toBeVisible();
  });
});
