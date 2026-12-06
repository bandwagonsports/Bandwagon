// Holding a team circle opens "Your teams"; focus must come back to that circle when it closes.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { Header } from "./Chrome";
import { pick } from "../test/fakeApi";

const team = (sport, id) => {
  const t = pick(sport, id);
  return { sp: sport, tid: id, t, key: `${sport}:${id}` };
};

afterEach(() => vi.useRealTimers());

function renderHeader(onManage) {
  return render(
    <Header
      tint="#004c54"
      streak={1}
      checkedIn
      bumping={false}
      streakOpen={false}
      onStreak={() => {}}
      onSettings={() => {}}
      settingsBtnRef={{ current: null }}
      teams={[team("NFL", "21"), team("NFL", "12")]}
      curKey="NFL:21"
      onPick={() => {}}
      onAdd={() => {}}
      onManage={onManage}
    />,
  );
}

describe("long-press on a team circle", () => {
  it("hands the held circle (not null) to the Your teams panel", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onManage = vi.fn();
    renderHeader(onManage);
    const circle = screen.getByRole("button", { name: /Chiefs/ });
    fireEvent.pointerDown(circle, { button: 0, clientX: 5, clientY: 5 });
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(onManage).toHaveBeenCalledTimes(1);
    expect(onManage.mock.calls[0][0]).toBe("NFL:12");
    expect(onManage.mock.calls[0][1]).toBe(circle);
  });

  it("letting go early does nothing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onManage = vi.fn();
    renderHeader(onManage);
    const circle = screen.getByRole("button", { name: /Chiefs/ });
    fireEvent.pointerDown(circle, { button: 0 });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    fireEvent.pointerUp(circle);
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(onManage).not.toHaveBeenCalled();
  });
});
