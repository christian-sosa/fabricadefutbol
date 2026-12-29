import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "@/components/layout/site-header";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  searchParams: new URLSearchParams(),
  refresh: vi.fn(),
  createClient: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  from: vi.fn(),
  unsubscribe: vi.fn(),
  unavailable: false
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => mocks.searchParams,
  useRouter: () => ({ refresh: mocks.refresh })
}));
vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => {
    mocks.createClient();
    if (mocks.unavailable) throw new Error("unavailable");
    return { from: mocks.from, auth: {
      getSession: mocks.getSession,
      signOut: mocks.signOut,
      onAuthStateChange: mocks.onAuthStateChange
    }};
  }
}));

describe("SiteHeader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pathname = "/";
    mocks.searchParams = new URLSearchParams();
    mocks.unavailable = false;
    mocks.getSession.mockResolvedValue({data: {session: {user: {id: "fixture"}}}});
    mocks.signOut.mockResolvedValue({error: null});
    mocks.onAuthStateChange.mockReturnValue({data: {subscription: {unsubscribe: mocks.unsubscribe}}});
  });

  it("reserva el código para el botón de confirmar y vuelve a consultar la sesión al salir de la pantalla", async () => {
    mocks.pathname = "/auth/confirm-email";
    mocks.searchParams = new URLSearchParams({ code: "fixture", next: "/invite/fixture" });
    const { rerender } = render(<SiteHeader />);
    await act(async () => vi.dynamicImportSettled());
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.onAuthStateChange).not.toHaveBeenCalled();

    mocks.pathname = "/groups";
    mocks.searchParams = new URLSearchParams();
    rerender(<SiteHeader />);
    expect(await screen.findByRole("link", { name: "Panel" })).toBeVisible();
    expect(mocks.createClient).toHaveBeenCalledOnce();
    expect(mocks.onAuthStateChange).toHaveBeenCalledOnce();

    mocks.pathname = "/auth/confirm-email";
    mocks.searchParams = new URLSearchParams({ code: "otro" });
    rerender(<SiteHeader />);
    await act(async () => vi.dynamicImportSettled());
    expect(mocks.unsubscribe).toHaveBeenCalledOnce();
    expect(mocks.createClient).toHaveBeenCalledOnce();
  });

  it.each([
    ["org=viernes", "/admin/login?next=%2Fadmin%3FpreferredOrg%3Dviernes", "/admin?preferredOrg=viernes", "/matches?org=viernes&module=groups"],
    ["org=viernes&org=sabado", "/admin/login", "/admin", "/matches?module=groups"]
  ])("solo conserva un grupo inequívoco al ingresar y navegar desde el ranking (%s)", async (query, login, panel, history) => {
    mocks.pathname = "/ranking";
    mocks.searchParams = new URLSearchParams(query);
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    render(<SiteHeader />);
    await waitFor(() => expect(mocks.onAuthStateChange).toHaveBeenCalledOnce());
    expect(screen.getByRole("link", { name: "Ingresar / Registro" })).toHaveAttribute("href", login);
    expect(screen.getByRole("link", { name: "Historial" })).toHaveAttribute("href", history);
    act(() => mocks.onAuthStateChange.mock.calls[0][0]("SIGNED_IN", { user: { id: "fixture" } }));
    expect(screen.getByRole("link", { name: "Panel" })).toHaveAttribute("href", panel);
  });

  it("conserva los cambios externos de sesión y libera la suscripción al desmontar", async () => {
    mocks.getSession.mockResolvedValue({data: {session: null}});
    const { unmount } = render(<SiteHeader />);
    await waitFor(() => expect(mocks.onAuthStateChange).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("link", {name: "Ingresar / Registro"})).toBeVisible();
    const onAuthChange = mocks.onAuthStateChange.mock.calls[0][0];
    act(() => onAuthChange("SIGNED_IN", {user: {id: "fixture"}}));
    expect(screen.getByRole("link", {name: "Panel"})).toBeVisible();
    act(() => onAuthChange("SIGNED_OUT", null));
    expect(screen.getByRole("link", {name: "Ingresar / Registro"})).toBeVisible();
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("no inicia suscripciones ni consultas del grupo si se desmonta mientras se carga el cliente", async () => {
    mocks.searchParams = new URLSearchParams("org=grupo-anterior");
    const { unmount } = render(<SiteHeader />);
    unmount();
    await act(async () => vi.dynamicImportSettled());
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.onAuthStateChange).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("cierra el menú con Escape y devuelve el foco a su disparador", async () => {
    const user = userEvent.setup();
    render(<SiteHeader />);
    await user.click(screen.getByRole("button", {name: "Abrir menu"}));
    const mobileNav = screen.getByRole("navigation", {name: "Navegación principal móvil"});
    within(mobileNav).getByRole("link", {name: "Grupos"}).focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", {name: "Navegación principal móvil"})).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Abrir menu"})).toHaveFocus();
  });

  it("cierra el menú al elegir la página actual aunque la URL no cambie", async () => {
    const user = userEvent.setup();
    render(<SiteHeader />);
    await user.click(screen.getByRole("button", {name: "Abrir menu"}));
    const currentLink = within(screen.getByRole("navigation", {name: "Navegación principal móvil"})).getByRole("link", {name: "Inicio"});
    expect(currentLink).toHaveAttribute("aria-current", "page");
    currentLink.addEventListener("click", (event) => event.preventDefault());
    await user.click(currentLink);
    expect(screen.getByRole("button", {name: "Abrir menu"})).toHaveAttribute("aria-expanded", "false");
  });

  it("conserva la temporada del ranking al abrir el historial desde escritorio y desde el menú móvil", async () => {
    const user = userEvent.setup();
    const season = "9f10c1e5-6e8b-4b82-87d8-3257351af7c8";
    mocks.pathname = "/ranking";
    mocks.searchParams = new URLSearchParams({ org: "grupo-a", season });
    mocks.unavailable = true;
    render(<SiteHeader />);

    const href = `/matches?season=${season}&org=grupo-a&module=groups`;
    expect(await screen.findByRole("link", { name: "Historial" })).toHaveAttribute("href", href);
    await user.click(screen.getByRole("button", { name: "Abrir menu" }));
    const links = screen.getAllByRole("link", { name: "Historial" });
    expect(links).toHaveLength(2);
    links.forEach((link) => expect(link).toHaveAttribute("href", href));
  });

  it("conserva la cuenta visible y permite reintentar si signOut devuelve un error", async () => {
    const user = userEvent.setup();
    mocks.signOut.mockResolvedValueOnce({error: {message: "Network error"}});
    render(<SiteHeader initialIsAuthenticated />);
    await user.click(await screen.findByRole("button", {name: "Salir"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos cerrar la sesión");
    expect(screen.getByRole("link", {name: "Panel"})).toBeVisible();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", {name: "Salir"}));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("link", {name: "Ingresar / Registro"})).toBeVisible();
  });

  it("maneja una excepción de red sin mostrar un cierre de sesión exitoso", async () => {
    mocks.signOut.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<SiteHeader initialIsAuthenticated />);
    await userEvent.click(await screen.findByRole("button", {name: "Salir"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Revisá tu conexión");
    expect(screen.getByRole("button", {name: "Salir"})).toBeEnabled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("evita solicitudes duplicadas mientras está cerrando la sesión", async () => {
    let finish!: (result: {error: null}) => void;
    mocks.signOut.mockImplementation(() => new Promise((resolve) => {finish = resolve;}));
    render(<SiteHeader initialIsAuthenticated />);
    await userEvent.click(await screen.findByRole("button", {name: "Salir"}));
    const pending = screen.getByRole("button", {name: "Cerrando sesión..."});
    expect(pending).toBeDisabled();
    await userEvent.click(pending);
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    await act(async () => finish({error: null}));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
