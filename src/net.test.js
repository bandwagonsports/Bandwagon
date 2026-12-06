import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchJSONWithTimeout } from "./net";

afterEach(() => vi.useRealTimers());

/** A body that never arrives, but rejects like a real one when the request is cancelled. */
const stalledBody = signal => () =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

describe("fetchJSONWithTimeout", () => {
  it("gives up when the headers arrive but the body stalls", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => ({ ok: true, status: 200, json: stalledBody(init.signal) })),
    );
    const p = fetchJSONWithTimeout("/api/x", undefined, 1000);
    const outcome = p.then(
      () => "resolved",
      e => e.name,
    );
    await vi.advanceTimersByTimeAsync(1001);
    expect(await outcome).toBe("AbortError");
  });

  it("returns the answer and the parsed body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ a: 1 }) })),
    );
    const { res, data } = await fetchJSONWithTimeout("/api/x");
    expect(res.status).toBe(200);
    expect(data).toEqual({ a: 1 });
  });

  it("gives data null (not a throw) for an error status whose body isn't JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError("nope");
        },
      })),
    );
    const { res, data } = await fetchJSONWithTimeout("/api/x");
    expect(res.status).toBe(502);
    expect(data).toBeNull();
  });

  it("throws when a good answer's body isn't JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("nope");
        },
      })),
    );
    await expect(fetchJSONWithTimeout("/api/x")).rejects.toThrow();
  });

  it("is cancelled by the caller's own signal, even while the body is still coming", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => ({ ok: true, status: 200, json: stalledBody(init.signal) })),
    );
    const outer = new AbortController();
    const p = fetchJSONWithTimeout("/api/x", { signal: outer.signal }, 60_000);
    const outcome = p.then(
      () => "resolved",
      e => e.name,
    );
    await Promise.resolve();
    outer.abort();
    expect(await outcome).toBe("AbortError");
  });
});
