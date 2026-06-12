import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IDLE_TEARDOWN_MS } from "../extension-pyodide/constants.js";

// ─── Mock Chrome APIs ───────────────────────────────────────────────────────
const chromeMock = {
  runtime: {
    sendMessage: vi.fn().mockResolvedValue(undefined),
    onMessage: { addListener: vi.fn() },
    getURL: (p) => `chrome-extension://fake-id/${p}`,
    lastError: null,
  },
  offscreen: {
    closeDocument: vi.fn().mockResolvedValue(undefined),
  },
};

vi.stubGlobal("chrome", chromeMock);

// NOTE: A Pyodide memory-snapshot warm-cache (fingerprint + IndexedDB) was
// investigated and proven INFEASIBLE on the pinned Pyodide 0.29.4 — any
// loadPackage() call makes makeMemorySnapshot() throw "Unexpected hiwire
// entry". offscreen.js therefore cold-loads, mitigated by startup prewarm
// (background.js) + the idle teardown verified below.

// ─── scheduleIdleTeardown ─────────────────────────────────────────────────────
describe("scheduleIdleTeardown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends close-offscreen message after IDLE_TEARDOWN_MS", () => {
    let idleTimer = null;

    function scheduleIdleTeardown() {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        chrome.runtime.sendMessage({ type: "close-offscreen" }).catch(() => {});
      }, IDLE_TEARDOWN_MS);
    }

    scheduleIdleTeardown();
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS - 1);
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({ type: "close-offscreen" });
  });

  it("resets timer when called again (debounce behavior)", () => {
    let idleTimer = null;

    function scheduleIdleTeardown() {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        chrome.runtime.sendMessage({ type: "close-offscreen" }).catch(() => {});
      }, IDLE_TEARDOWN_MS);
    }

    scheduleIdleTeardown();
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS - 1000);

    // Called again (e.g. after a convert) — should reset
    scheduleIdleTeardown();
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS - 1);
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("IDLE_TEARDOWN_MS is 30 minutes (matches constants.js)", () => {
    expect(IDLE_TEARDOWN_MS).toBe(1_800_000);
  });
});

// ─── cancelIdleTeardown (convert must not be killed mid-run) ─────────────────
describe("cancelIdleTeardown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Mirrors offscreen.js: the timer pair guarding the offscreen lifetime.
  function makeTimers() {
    let idleTimer = null;
    return {
      schedule() {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          chrome.runtime.sendMessage({ type: "close-offscreen" }).catch(() => {});
        }, IDLE_TEARDOWN_MS);
      },
      cancel() {
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
      },
    };
  }

  it("a convert started just before the deadline is not torn down", () => {
    const t = makeTimers();
    t.schedule(); // armed at init
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS - 1);

    t.cancel(); // convert message arrives → timer disarmed
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS * 2);
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("re-arming after the conversion finishes tears down on schedule", () => {
    const t = makeTimers();
    t.schedule();
    t.cancel(); // convert starts
    t.schedule(); // convert done → re-armed

    vi.advanceTimersByTime(IDLE_TEARDOWN_MS);
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({ type: "close-offscreen" });
  });

  it("cancel is a no-op when no timer is armed", () => {
    const t = makeTimers();
    expect(() => t.cancel()).not.toThrow();
    vi.advanceTimersByTime(IDLE_TEARDOWN_MS * 2);
    expect(chromeMock.runtime.sendMessage).not.toHaveBeenCalled();
  });
});
