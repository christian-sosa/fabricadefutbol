import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AdminMatchOverview } from "@/components/admin/admin-match-overview";

describe("resumen operativo de partidos", () => {
  const overview = {
    matches: [{ id: "finished", scheduled_at: "2026-09-20T12:00:00Z", modality: "9v9", status: "finished" } as const],
    pendingResult: { id: "pending", scheduled_at: "2026-09-24T12:00:00Z", modality: "11v11", status: "confirmed" } as const,
    nextMatch: { id: "future", scheduled_at: "2026-10-01T12:00:00Z", modality: "10v10", status: "confirmed" } as const,
    draftMatch: { id: "draft", scheduled_at: "2026-09-26T12:00:00Z", modality: "6v6", status: "draft" } as const
  };

  it("ofrece las acciones aunque queden fuera de recientes, sin reconfirmar finalizados", () => {
    render(<AdminMatchOverview canWrite organizationSlug="la-banda" {...overview} />);
    expect(screen.getByRole("link", { name: /Hay un resultado por cargar/ })).toHaveAttribute("href", "/admin/matches/pending/result?org=la-banda");
    expect(screen.getByRole("link", { name: /Finalizado/ })).toHaveAttribute("href", "/admin/matches/finished?org=la-banda");
    expect(screen.getByRole("link", { name: /Nuevo partido/ })).toHaveAttribute("href", "/admin/matches/new?org=la-banda");
    expect(screen.getByRole("link", { name: /Próximo partido confirmado/ })).toHaveAttribute("href", "/admin/matches/future?org=la-banda");
    expect(screen.getByRole("link", { name: /Retomar borrador/ })).toHaveAttribute("href", "/admin/matches/draft?org=la-banda");
  });

  it("mantiene accesos de consulta sin acciones de escritura para solo lectura", () => {
    render(<AdminMatchOverview canWrite={false} organizationSlug="la-banda" {...overview} />);
    expect(screen.getByText("Solo lectura")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Nuevo partido|Cargar resultado|Retomar borrador/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver todos/ })).toHaveAttribute("href", "/admin/matches?org=la-banda");
  });
});
