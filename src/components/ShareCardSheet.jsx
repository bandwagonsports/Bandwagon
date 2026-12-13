// "Share this recap": a small sheet that previews the share picture. The picture is made as soon as the sheet
// opens, so the Share button can hand it to the phone's share menu the moment it is tapped (phones refuse
// a share that starts after waiting). If a picture can't be made or shared, the same button shares text.
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { C, BODY_FONT } from "../theme";
import { cardModel, buildShareCard } from "../shareCard";
import { recapShare, shareOrCopy } from "../share";
import { Shimmer, useDialog } from "./common";

export default function ShareCardSheet({ team, sport, scores, recap, now, onClose, onDone, returnFocusRef }) {
  const boxRef = useRef(null);
  const closeRef = useRef(null);
  const model = useMemo(() => cardModel(team, sport, scores, recap, now), [team, sport, scores, recap, now]);
  const [card, setCard] = useState(null); // { dataUrl, file, alt }
  const [state, setState] = useState("preparing"); // preparing | ready | text
  const [failed, setFailed] = useState(false);
  useDialog({ onClose, initialFocusRef: closeRef, returnFocusRef, containerRef: boxRef, trap: true });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (!model) throw new Error("nothing to draw");
        const made = await buildShareCard(model, team);
        if (!live) return;
        setCard(made);
        setState("ready");
      } catch {
        if (live) setState("text"); // no canvas, or drawing failed: text only
      }
    })();
    return () => {
      live = false;
    };
  }, [model, team]);

  // Can this browser's share menu take the picture? If not, the button shares the text instead.
  const picture = state === "ready" && !!globalThis.navigator?.canShare?.({ files: [card.file] });
  const note =
    state === "text"
      ? "A picture couldn't be made on this device. You can share the text instead."
      : state === "ready" && !picture
        ? "This browser can't share pictures, so the text will be shared or copied instead."
        : null;

  function share() {
    // No waiting before this call: the share menu must start straight from the tap
    const item = {
      ...recapShare(team, sport, scores?.lastGame, model?.recapDropped ? "" : recap),
      files: picture ? [card.file] : undefined,
    };
    shareOrCopy(item).then(result => {
      if (result === "shared") onClose();
      else if (result === "copied") {
        onClose();
        onDone?.("Copied. Paste it anywhere.");
      } else if (result === "failed") setFailed(true);
    });
  }

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="sharecard-title" className="sheet share-sheet">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flex: "none" }}>
          <h2 id="sharecard-title" style={{ fontSize: 22, fontWeight: 900, color: C.cream }}>
            Share this recap
          </h2>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close share">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="share-body" data-testid="share-body">
          <div style={{ margin: "14px auto", maxWidth: 320 }}>
            {state === "ready" ? (
              <img
                src={card.dataUrl}
                alt={card.alt}
                width={320}
                height={400}
                style={{
                  display: "block",
                  width: "100%",
                  height: "auto",
                  borderRadius: 12,
                  border: `1px solid ${C.dusty}33`,
                }}
              />
            ) : state === "preparing" ? (
              <div style={{ aspectRatio: "4 / 5", background: C.bgDeep, borderRadius: 12, padding: "0 16px" }}>
                <Shimmer lines={5} label="Making your picture…" />
              </div>
            ) : null}
          </div>

          <p style={{ marginBottom: 10 }}>
            {model?.recapDropped
              ? "The picture has only this team and its public scores (latest result, record and current run). The AI-written recap was left off because its scores didn't match the real results. Nothing about you."
              : "The picture has only this team, its public scores (latest result, record and current run) and the AI-written recap. Nothing about you."}
          </p>
          {note && (
            <p role="status" style={{ marginBottom: 10 }}>
              {note}
            </p>
          )}
        </div>

        <div className="share-foot">
          {failed && (
            <p role="alert" style={{ marginBottom: 10, color: C.redText, fontFamily: BODY_FONT }}>
              Couldn't share. Try again.
            </p>
          )}
          <button
            className="btn"
            onClick={share}
            disabled={state === "preparing"}
            aria-busy={state === "preparing"}
            style={{
              width: "100%",
              background: state === "preparing" ? C.bgDeep : C.gold,
              color: state === "preparing" ? C.dusty : C.midnight,
            }}
          >
            {state === "preparing" ? "Making your picture…" : picture ? "Share picture" : "Share text"}
          </button>
        </div>
      </div>
    </>
  );
}
