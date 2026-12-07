// A team's Home when there's no next game: a failed soccer fixtures request must not read as the offseason.
import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import TeamHome from "./TeamHome";
import { pick } from "../test/fakeApi";

it("says the upcoming matches didn't load, not 'offseason'", () => {
  render(
    <TeamHome
      team={pick("ENG1", "359")}
      sport="ENG1"
      scores={{ nextGame: null, games: [], scheduleIncomplete: true }}
      now={new Date(2026, 11, 4)}
    />,
  );
  expect(screen.getByText("Schedule unavailable")).toBeInTheDocument();
  expect(screen.getByText("Upcoming matches didn't load. Try Refresh.")).toBeInTheDocument();
  expect(screen.queryByText(/Offseason/)).not.toBeInTheDocument();
});
