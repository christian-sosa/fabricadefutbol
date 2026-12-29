import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AdminInviteLink } from "@/app/admin/(panel)/admins/invite-link";

const url = "https://example.test/invite/fixture";
describe("enlace para invitar al grupo", () => {
  it("copia el enlace exacto y muestra el vencimiento en hora de Buenos Aires", async () => {
    const user = userEvent.setup();
    render(<AdminInviteLink url={url} expiresAt="2027-01-01T01:30:00Z" />);
    expect(screen.getByText(/Vence/)).toHaveTextContent(/31\/12\/2026.*22:30/);
    await user.click(screen.getByRole("button", { name: "Copiar enlace" }));
    expect(await navigator.clipboard.readText()).toBe(url);
    expect(screen.getByRole("status")).toHaveTextContent(/Enlace copiado/);
  });
  it("ofrece el enlace seleccionado para copiar a mano si el navegador deniega el portapapeles", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<AdminInviteLink url={url} expiresAt={null} />);
    await user.click(screen.getByRole("button", { name: "Copiar enlace" }));
    const field = screen.getByRole("textbox", { name: "Enlace para copiar" }) as HTMLInputElement;
    expect(field).toHaveValue(url);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(url.length);
    expect(screen.queryByText(/Vence/)).toBeNull();
  });
});
