// Schedule tab: a failed soccer fixtures request must not read as "no upcoming games".
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ScheduleTab, { AllSchedule } from "./ScheduleTab";
import { pick } from "../test/fakeApi";

const NOT_LOADED = "Upcoming matches didn't load. Try Refresh.";
const arsenal = pick("ENG1", "359");
const now = new Date(2026, 11, 4);

const one = scores => render(<ScheduleTab team={arsenal} tc="#000000" ta="#ffffff" scores={scores} now={now} />);
const all = data =>
  render(
    <AllSchedule
      teams={[{ key: "ENG1:359", sp: "ENG1", t: arsenal }]}
      scoresMap={{ "ENG1:359": { data } }}
      now={now}
    />,
  );

describe("upcoming matches that didn't load", () => {
  it("one team", () => {
    one({ games: [], scheduleIncomplete: true });
    expect(screen.getByText(NOT_LOADED)).toBeInTheDocument();
    expect(screen.queryByText("No upcoming games on the schedule.")).not.toBeInTheDocument();
  });

  it("all teams", () => {
    all({ games: [], scheduleIncomplete: true });
    expect(screen.getByText(NOT_LOADED)).toBeInTheDocument();
    expect(screen.queryByText("No games for your teams in the next two weeks.")).not.toBeInTheDocument();
  });

  it("a complete schedule with nothing coming up says so as before", () => {
    one({ games: [] });
    all({ games: [] });
    expect(screen.getByText("No upcoming games on the schedule.")).toBeInTheDocument();
    expect(screen.getByText("No games for your teams in the next two weeks.")).toBeInTheDocument();
    expect(screen.queryByText(NOT_LOADED)).not.toBeInTheDocument();
  });
});
