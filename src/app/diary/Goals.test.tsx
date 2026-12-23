import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { GoalsProgress } from "./Goals";
import { goalPoints, nextStep } from "./goalSteps";
import type { CampaignGoal, CampaignReward } from "./diary";

const goal = (p: Partial<CampaignGoal>): CampaignGoal => ({
  code: "goal_1", title: "Dê o primeiro passo", kind: "actions", points: 20, required: true, due_on: "2027-01-22",
  met: false, progress: 0, target: 2, reachable: true, pending: ["pay_goal"], ...p,
});

const january: CampaignGoal[] = [
  goal({ code: "goal_1", met: true, progress: 2, pending: [] }),
  goal({ code: "goal_2", title: "Organize sua rotina", points: 15, due_on: "2027-01-24", progress: 1, pending: ["reminder"] }),
  goal({ code: "goal_3", title: "Amplie oportunidades", points: 15, due_on: "2027-02-01", target: 1, pending: ["conexoes"] }),
  goal({ code: "goal_4", title: "Construa um hábito", kind: "streak", points: 50, due_on: "2027-02-15", progress: 4, target: 15, pending: null }),
];

const reward = (goals: CampaignGoal[], p: Partial<CampaignReward> = {}): CampaignReward => ({
  campaign: "Desafio 30 Dias", reward_cents: 5000, until: "2027-02-16", open_days: 30, kept: 5,
  completed: false, paid_at: null, on_track: true, goals, ...p,
});

describe("a campaign's goals", () => {
  it("counts her points out of the campaign's", () => {
    expect(goalPoints(january)).toEqual({ earned: 20, total: 100 });
  });

  it("leads her to the first step left of the first goal not met", () => {
    const step = nextStep(january);
    expect(step?.goal.code).toBe("goal_2");
    expect(step?.to).toBe("/app/diario/perfil/lembretes");
  });

  it("skips a goal she can no longer meet", () => {
    const step = nextStep([{ ...january[1], reachable: false }, january[3]]);
    expect(step?.goal.code).toBe("goal_4");
    expect(step?.to).toBe("/app/diario");
  });

  it("shows the points, each goal and one next step", () => {
    render(<MemoryRouter><GoalsProgress r={reward(january)} /></MemoryRouter>);
    expect(screen.getByText("20 of 100")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("4 of 15 days · by 15/02/2027")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/app/diario/perfil/lembretes");
  });

  it("offers no step once she completed or can no longer", () => {
    const { rerender } = render(<MemoryRouter><GoalsProgress r={reward(january, { completed: true })} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<MemoryRouter><GoalsProgress r={reward(january, { on_track: false })} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
