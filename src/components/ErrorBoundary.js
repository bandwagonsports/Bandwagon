// Last line of defense: if anything in the app crashes while drawing, show a friendly screen
// instead of a blank page. Offers a reload, and "Clear my data" in case bad saved data is the cause.
// Styles are inline on purpose: this must work even if the rest of the app's styling never loaded.
import { Component } from "react";
import { C, BODY_FONT, HEAD_FONT } from "../theme";
import { clearSaved } from "../storage";

const btn = {
  font: `600 15px ${BODY_FONT}`,
  padding: "12px 20px",
  borderRadius: 10,
  cursor: "pointer",
  minWidth: 200,
};

export default class ErrorBoundary extends Component {
  state = { crashed: false, clearing: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error, info) {
    // Stays in the visitor's own browser console; nothing is sent anywhere
    console.error("[Bandwagon] app crashed:", error, info?.componentStack);
  }

  reload = () => window.location.reload();

  clearData = async () => {
    if (!window.confirm("Clear your teams and streak from this device, then reload? This can't be undone.")) return;
    this.setState({ clearing: true });
    await clearSaved();
    window.location.reload();
  };

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main
        role="alert"
        style={{
          minHeight: "100vh",
          background: C.bg,
          color: C.cream,
          fontFamily: BODY_FONT,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "40px 24px",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontFamily: HEAD_FONT, fontWeight: 900, fontSize: 34, letterSpacing: 1, margin: "0 0 10px" }}>
          Something went wrong
        </h1>
        <p style={{ color: C.dusty, fontSize: 15, maxWidth: 360, margin: "0 0 26px", lineHeight: 1.5 }}>
          Bandwagon hit a snag. Reloading usually fixes it. If it keeps happening, clearing your saved data on this
          device will (you'll pick your teams again).
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
          <button
            type="button"
            onClick={this.reload}
            style={{ ...btn, background: C.gold, color: C.midnight, border: "none" }}
          >
            Reload
          </button>
          <button
            type="button"
            onClick={this.clearData}
            disabled={this.state.clearing}
            style={{ ...btn, background: "transparent", color: C.cream, border: `1px solid ${C.dusty}66` }}
          >
            {this.state.clearing ? "Clearing…" : "Clear my data"}
          </button>
        </div>
      </main>
    );
  }
}
