// The share sheet: the picture is ready before Share is tapped, the share starts straight from the tap,
// and every way it can go wrong ends in sharing or copying text.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ShareCardSheet from "./ShareCardSheet";
import TeamHome from "./TeamHome";
import { SITE_URL } from "../share";
import { CSS } from "../theme";
import { pick } from "../test/fakeApi";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const NOW = new Date(2026, 11, 8, 12);
const team = pick("NFL", "21");
const last = {
  id: "g3",
  date: new Date(2026, 11, 6, 12).toISOString(),
  completed: true,
  result: "W",
  teamScore: 27,
  oppScore: 20,
  homeAway: "home",
  oppAbbr: "DAL",
};
const scores = { games: [last], lastGame: last, record: "10-4", recordLabel: "This season" };
const RECAP = "The Eagles beat Dallas 27-20 at home.";

function drawingWorks() {
  const ctx = new Proxy(
    { measureText: s => ({ width: s.length * 10 }), font: "", fillStyle: "" },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => Object.assign(o, { [k]: v }) && true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(PNG);
}
const setNav = props =>
  Object.entries(props).forEach(([k, v]) => Object.defineProperty(navigator, k, { value: v, configurable: true }));

beforeEach(() => {
  drawingWorks();
  setNav({ share: undefined, canShare: undefined, clipboard: undefined });
});
afterEach(() => {
  vi.restoreAllMocks();
  setNav({ share: undefined, canShare: undefined, clipboard: undefined });
});

function open(props = {}) {
  const onClose = vi.fn();
  const onDone = vi.fn();
  const view = render(
    <ShareCardSheet
      team={team}
      sport="NFL"
      scores={scores}
      recap={RECAP}
      now={NOW}
      onClose={onClose}
      onDone={onDone}
      {...props}
    />,
  );
  return { onClose, onDone, ...view };
}
const shareButton = name => screen.getByRole("button", { name });

describe("picture ready, browser can share pictures", () => {
  it("shows the preview with alt text and enables Share once the picture is made", async () => {
    setNav({ share: vi.fn().mockResolvedValue(), canShare: () => true });
    open();
    expect(screen.getByRole("button", { name: "Making your picture…" })).toBeDisabled();
    const img = await screen.findByRole("img");
    expect(img).toHaveAttribute("src", PNG); // a data: address, which the security policy allows
    expect(img.getAttribute("alt")).toMatch(
      /WIN 27–20 vs DAL.*AI-written recap.*Not affiliated with any team or league/,
    );
    expect(shareButton("Share picture")).toBeEnabled();
  });

  it("starts the share straight from the tap, with the picture and the plain link", async () => {
    const share = vi.fn().mockResolvedValue();
    setNav({ share, canShare: () => true });
    const { onClose } = open();
    await screen.findByRole("img");
    fireEvent.click(shareButton("Share picture"));
    expect(share).toHaveBeenCalledTimes(1); // synchronously: nothing is awaited between the tap and the share menu
    const data = share.mock.calls[0][0];
    expect(data.files).toHaveLength(1);
    expect(data.files[0].name).toBe("bandwagon-eagles.png");
    expect(data.files[0].type).toBe("image/png");
    expect(data.url).toBe(SITE_URL);
    expect(data.text).toMatch(/AI-written recap/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closing the share menu keeps the sheet open and says nothing", async () => {
    setNav({
      share: vi.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "AbortError" })),
      canShare: () => true,
    });
    const { onClose, onDone } = open();
    await screen.findByRole("img");
    await userEvent.setup().click(shareButton("Share picture"));
    expect(onClose).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("falls back to text", () => {
  it("a browser that can't share pictures shares the text, and says so", async () => {
    const share = vi.fn().mockResolvedValue();
    setNav({ share, canShare: d => !d.files });
    open();
    await screen.findByRole("img");
    expect(screen.getByRole("status")).toHaveTextContent(/can't share pictures/);
    fireEvent.click(shareButton("Share text"));
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0].files).toBeUndefined();
  });

  it("no canvas on this device: no preview, text is shared, nothing breaks", async () => {
    HTMLCanvasElement.prototype.getContext.mockReturnValue(null);
    const share = vi.fn().mockResolvedValue();
    setNav({ share });
    open();
    expect(await screen.findByRole("status")).toHaveTextContent(/picture couldn't be made/);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    fireEvent.click(shareButton("Share text"));
    expect(share.mock.calls[0][0].files).toBeUndefined();
    expect(share.mock.calls[0][0].text).toMatch(/Eagles: W 27–20 vs DAL/);
  });

  it("drawing that throws is the same as no canvas", async () => {
    HTMLCanvasElement.prototype.toDataURL.mockImplementation(() => {
      throw new Error("tainted");
    });
    open();
    expect(await screen.findByRole("status")).toHaveTextContent(/picture couldn't be made/);
    expect(shareButton("Share text")).toBeEnabled();
  });

  it("no share menu at all: the text is copied, the sheet closes and a message says so", async () => {
    const writeText = vi.fn().mockResolvedValue();
    setNav({ clipboard: { writeText } });
    const { onClose, onDone } = open();
    await screen.findByRole("img");
    fireEvent.click(shareButton("Share text")); // (user-event would swap in its own clipboard)
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(SITE_URL));
    expect(onClose).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith("Copied. Paste it anywhere.");
  });

  it("nothing works: an error shows in the sheet, which stays open", async () => {
    const { onClose } = open();
    await screen.findByRole("img");
    fireEvent.click(shareButton("Share text"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't share. Try again.");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the sheet as a dialog", () => {
  it("is a labelled dialog, focus starts on Close, Escape closes it", async () => {
    const { onClose } = open();
    expect(screen.getByRole("dialog", { name: "Share this recap" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close share" })).toHaveFocus();
    await screen.findByRole("img");
    await userEvent.setup().keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("has no animation of its own: it reuses the sheet's fade", () => {
    open();
    expect(screen.getByRole("dialog")).toHaveClass("sheet");
  });
});

describe("small phones: the sheet scrolls and Share stays reachable", () => {
  it("the picture and notes scroll in their own body; the button sits outside it, in the footer", async () => {
    setNav({ share: vi.fn().mockResolvedValue(), canShare: () => true });
    open();
    await screen.findByRole("img");
    const body = screen.getByTestId("share-body");
    const button = shareButton("Share picture");
    expect(screen.getByRole("dialog")).toHaveClass("share-sheet");
    expect(body).toContainElement(screen.getByRole("img"));
    expect(body).not.toContainElement(button);
    expect(button.parentElement).toHaveClass("share-foot");
  });

  it("the Close button stays in the header row with the title, outside the scrolling body", () => {
    open();
    const close = screen.getByRole("button", { name: "Close share" });
    expect(close.parentElement).toContainElement(screen.getByRole("heading", { name: "Share this recap" }));
    expect(screen.getByTestId("share-body")).not.toContainElement(close);
  });

  it("a failed share shows its message beside the button, not inside the scrolling part", async () => {
    open();
    await screen.findByRole("img");
    fireEvent.click(shareButton("Share text"));
    const alert = await screen.findByRole("alert");
    expect(screen.getByTestId("share-body")).not.toContainElement(alert);
    expect(alert.parentElement).toBe(shareButton("Share text").parentElement);
  });

  // This only checks the stylesheet text (jsdom does no layout). Whether the sheet really scrolls and clears the
  // home bar needs a check on a real phone.
  it("its stylesheet caps the height to the visible viewport and keeps the footer clear of the home bar", () => {
    const rule = name => CSS.match(new RegExp(`${name.replace(/\./g, "\\.")}\\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule(".sheet.share-sheet")).toMatch(/max-height:88vh;max-height:min\(88vh,88dvh\)/); // old browsers keep 88vh
    expect(rule(".sheet.share-sheet")).toMatch(/flex-direction:column/);
    expect(rule(".sheet.share-sheet")).toMatch(/overflow:hidden/);
    expect(rule(".sheet.share-sheet")).toMatch(/padding-bottom:0(;|$)/); // the footer supplies the bottom space
    expect(rule(".share-foot")).toMatch(/padding:10px 0 calc\(16px \+ env\(safe-area-inset-bottom\)\)/);
    expect(rule(".share-body")).toMatch(/overflow-y:auto/);
    expect(rule(".share-body")).toMatch(/min-height:0/);
    expect(rule(".share-foot")).toMatch(/env\(safe-area-inset-bottom\)/);
  });
});

describe("opened from What You Missed", () => {
  const home = () =>
    render(
      <TeamHome
        team={team}
        sport="NFL"
        tc={team.color}
        scores={scores}
        meat={{ whatYouMissed: RECAP }}
        onSeeTakes={() => {}}
        onToast={() => {}}
        now={NOW}
      />,
    );

  it("the Share button opens the sheet, and closing it puts focus back on the button", async () => {
    const user = userEvent.setup();
    home();
    const button = screen.getByRole("button", { name: "Share Eagles recap" });
    await user.click(button);
    expect(screen.getByRole("dialog", { name: "Share this recap" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close share" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("there is no Share button for a stand-in message", () => {
    render(
      <TeamHome
        team={team}
        sport="NFL"
        tc={team.color}
        scores={scores}
        meat={{ whatYouMissed: "Recap is warming up. Try again in a minute." }}
        onSeeTakes={() => {}}
        onToast={() => {}}
        now={NOW}
      />,
    );
    expect(screen.queryByRole("button", { name: /Share/ })).not.toBeInTheDocument();
  });
});

describe("recap with a wrong score", () => {
  const wrong = { ...last, teamScore: 38, oppScore: 39, result: "L", opponent: "Arizona Cardinals", oppAbbr: "ARI" };
  const live = { games: [wrong], lastGame: wrong, record: "4-8", recordLabel: "Season overall" };
  const BAD = "The Eagles dropped a tight 39-38 heartbreaker to the Arizona Cardinals.";

  it("says the recap was left off, and the picture's description has no recap", async () => {
    setNav({ share: vi.fn().mockResolvedValue(), canShare: () => true });
    open({ scores: live, recap: BAD });
    const img = await screen.findByRole("img");
    expect(img.getAttribute("alt")).not.toMatch(/Recap:|AI-written/);
    expect(img.getAttribute("alt")).toMatch(/LOSS 38–39 vs ARI.*Not affiliated/);
    expect(screen.getByText(/recap was left off because its scores didn't match/)).toBeInTheDocument();
  });

  it("the text that is shared does not carry the wrong recap either", async () => {
    const share = vi.fn().mockResolvedValue();
    setNav({ share, canShare: () => true });
    open({ scores: live, recap: BAD });
    await screen.findByRole("img");
    fireEvent.click(shareButton("Share picture"));
    expect(share.mock.calls[0][0].text).not.toMatch(/heartbreaker/);
  });
});
