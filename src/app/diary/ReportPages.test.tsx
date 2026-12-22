import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ReportPages } from "./ui";

describe("Relatórios' two pages", () => {
  it("puts Meu MEI beside Meu negócio, and marks the one on screen", () => {
    render(<MemoryRouter initialEntries={["/app/diario/mei"]}><ReportPages /></MemoryRouter>);
    const mei = screen.getByRole("link", { name: "My MEI" });
    expect(mei).toHaveAttribute("href", "/app/diario/mei");
    expect(mei).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "My business" })).not.toHaveAttribute("aria-current");
  });
});
