import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WhatsAppShareButton } from "@/components/matches/whatsapp-share-button";
import { buildWhatsAppShareUrl } from "@/lib/share";

vi.mock("@vercel/analytics", () => ({
  track: vi.fn()
}));

describe("WhatsAppShareButton", () => {
  it("copia el mismo mensaje que abre WhatsApp con hora local, cancha y enlace", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<WhatsAppShareButton matchUrl="https://example.org/matches/1?org=barrio"
      scheduledAt="2026-12-31T23:30:00Z" location="Cancha Norte" />);
    await user.click(screen.getByText("Vista previa del mensaje"));
    const preview = screen.getByLabelText("Texto para WhatsApp");
    expect(preview).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copiar mensaje" }));
    const text = await navigator.clipboard.readText();
    expect(preview.textContent).toBe(text);
    expect(text).toContain("31/12/2026 23:30");
    expect(text).toContain("Cancha Norte");
    expect(text).toMatch(/https:\/\/example.org\/matches\/1\?org=barrio$/);
    expect(open).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Compartir en WhatsApp" }));
    expect(new URL(String(open.mock.calls[0][0])).searchParams.get("text")).toBe(text);
  });

  it("ofrece selección manual sin inventar una cancha si el navegador no puede copiar", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
    render(<WhatsAppShareButton matchUrl="https://example.org/matches/2"
      scheduledAt="2027-01-01T00:30:00Z" location={null} />);
    await user.click(screen.getByRole("button", { name: "Copiar mensaje" }));
    const field = await screen.findByRole("textbox", { name: "Mensaje para copiar" });
    expect((field as HTMLTextAreaElement).value).toContain("01/01/2027 00:30 hs · Cancha por confirmar");
    expect(field).toHaveFocus();
  });

  it("abre WhatsApp con el mensaje del partido", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const { track } = await import("@vercel/analytics");
    const matchUrl = "https://fabricadefutbol.com.ar/matches/abc-123";

    render(<WhatsAppShareButton matchUrl={matchUrl} />);

    await user.click(screen.getByRole("button", { name: "Compartir en WhatsApp" }));

    expect(openSpy).toHaveBeenCalledWith(
      buildWhatsAppShareUrl({ matchUrl }, "web"),
      "_blank",
      "noopener,noreferrer"
    );
    expect(track).toHaveBeenCalledWith("match_shared", {
      source: "match_detail"
    });
  });
});
