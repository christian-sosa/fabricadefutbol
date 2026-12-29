import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ForgotPasswordPage from "@/app/admin/(auth)/forgot-password/page";
import ResetPasswordPage from "@/app/admin/(auth)/reset-password/page";
import ConfirmEmailPage from "@/app/auth/confirm-email/page";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "account" } } }) } })
}));

const next = "/invite/00000000-0000-4000-8000-000000000001";
const encoded = encodeURIComponent(next);

describe("continuidad del acceso desde un correo", () => {
  it("mantiene el destino en ambos formularios y al volver al ingreso", async () => {
    const searchParams = Promise.resolve({ next });
    const { unmount } = render(await ForgotPasswordPage({ searchParams }));
    expect(screen.getByRole("heading", { name: "Recuperar contraseña", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver a ingresar" })).toHaveAttribute("href", `/admin/login?next=${encoded}`);
    const request = screen.getByRole("button", { name: "Enviar enlace de recuperación" }).closest("form")!;
    expect(new FormData(request).get("next")).toBe(next);
    unmount();

    render(await ResetPasswordPage({ searchParams }));
    expect(screen.getByRole("heading", { name: "Elegí una nueva contraseña", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Solicitar otro enlace" })).toHaveAttribute("href", `/admin/forgot-password?next=${encoded}`);
    const reset = screen.getByRole("button", { name: "Guardar contraseña" }).closest("form")!;
    expect(new FormData(reset).get("next")).toBe(next);
  });
  it.each(["code", "token_hash"])("requiere un toque explícito para confirmar por %s y conserva el destino", async (field) => {
    const searchParams = Promise.resolve({ next, [field]: "test" });
    render(await ConfirmEmailPage({ searchParams }));
    expect(screen.getByRole("heading", { name: "Confirmar cuenta", level: 1 })).toBeInTheDocument();
    const form = screen.getByRole("button", { name: "Confirmar y continuar" }).closest("form")!;
    expect(form).toHaveAttribute("action", "/auth/confirm");
    expect(new FormData(form).get(field)).toBe("test");
    expect(new FormData(form).get("next")).toBe(next);
  });
  it("permite ingresar desde una confirmación incompleta sin perder la invitación", async () => {
    render(await ConfirmEmailPage({ searchParams: Promise.resolve({ next }) }));
    expect(screen.getByRole("link")).toHaveAttribute("href", `/admin/login?next=${encoded}`);
  });
});
