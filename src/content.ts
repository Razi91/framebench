import { summarize } from "./frame-stats";

const ROOT_ID = "framebench-overlay";
const ROLLING_WINDOW_FRAMES = 300;
const RENDER_INTERVAL_MS = 250;
const LONG_FRAME_MS = 50;
const SESSION_FRAMES_CAPACITY = 1_000_000;

let sessionFrameTimes = new Float64Array(SESSION_FRAMES_CAPACITY);
let sessionFrameCount = 0;
let lastTimestamp: number | null = null;
let lastFrameTimeMs: number | null = null;
let sessionActiveMs = 0;
let invalidSampleCount = 0;
let sessionStartedAtIso = "";
let userPaused = false;
let rafId: number | null = null;
let renderTimer: number | null = null;
let pauseButton: HTMLButtonElement | null = null;
let statusElement: HTMLParagraphElement | null = null;
let metricElements: Record<string, HTMLElement> = {};

function el(tag: string, className: string | null, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function normalizeHostname(hostname: string | null): string {
  return String(hostname || "").toLowerCase().replace(/\.$/, "");
}

function recordedFrames(): Float64Array {
  return sessionFrameTimes.subarray(0, sessionFrameCount);
}

function rollingFrames(): Float64Array {
  return sessionFrameTimes.subarray(Math.max(0, sessionFrameCount - ROLLING_WINDOW_FRAMES), sessionFrameCount);
}

function appendFrameTime(frameTimeMs: number): void {
  if (sessionFrameCount === sessionFrameTimes.length) {
    const expanded = new Float64Array(sessionFrameTimes.length * 2);
    expanded.set(sessionFrameTimes);
    sessionFrameTimes = expanded;
  }

  sessionFrameTimes[sessionFrameCount] = frameTimeMs;
  sessionFrameCount += 1;
}

function schedule(): void {
  if (rafId !== null || userPaused || document.hidden) return;
  rafId = window.requestAnimationFrame(tick);
}

function render(): void {
  if (!statusElement || !pauseButton) return;

  const sessionSummary = summarize(recordedFrames(), LONG_FRAME_MS);
  const rollingSummary = summarize(rollingFrames(), LONG_FRAME_MS);
  const currentFps = lastFrameTimeMs === null ? null : 1000 / lastFrameTimeMs;

  const state = document.hidden ? "hidden" : userPaused ? "paused" : "measuring";
  statusElement.textContent = state;
  pauseButton.textContent = userPaused ? "Resume" : "Pause";

  const values: Record<string, string> = {
    currentFrameTimeMs: formatMs(lastFrameTimeMs),
    currentFps: formatFps(currentFps),
    rollingFps: formatFps(rollingSummary.fps),
    rollingMeanFrameTimeMs: formatMs(rollingSummary.meanFrameTimeMs),
    rollingP50FrameTimeMs: formatMs(rollingSummary.p50FrameTimeMs),
    rollingP95FrameTimeMs: formatMs(rollingSummary.p95FrameTimeMs),
    rollingP99FrameTimeMs: formatMs(rollingSummary.p99FrameTimeMs),
    sessionSampleCount: String(sessionSummary.sampleCount),
    sessionFps: formatFps(sessionSummary.fps),
    sessionMeanFrameTimeMs: formatMs(sessionSummary.meanFrameTimeMs),
    sessionMinFrameTimeMs: formatMs(sessionSummary.minFrameTimeMs),
    sessionMaxFrameTimeMs: formatMs(sessionSummary.maxFrameTimeMs),
    sessionP50FrameTimeMs: formatMs(sessionSummary.p50FrameTimeMs),
    sessionP95FrameTimeMs: formatMs(sessionSummary.p95FrameTimeMs),
    sessionP99FrameTimeMs: formatMs(sessionSummary.p99FrameTimeMs),
    longFrameCount: String(sessionSummary.longFrameCount),
    sessionActiveMs: formatDuration(sessionActiveMs),
  };

  for (const [key, value] of Object.entries(values)) {
    const metricElement = metricElements[key];
    if (metricElement) metricElement.textContent = value;
  }
}

function tick(timestamp: number): void {
  rafId = null;

  if (userPaused) return;

  if (document.hidden) {
    lastTimestamp = null;
    schedule();
    return;
  }

  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) {
    lastTimestamp = null;
    invalidSampleCount += 1;
    schedule();
    return;
  }

  if (lastTimestamp === null) {
    lastTimestamp = timestamp;
  } else {
    const frameTimeMs = timestamp - lastTimestamp;
    lastTimestamp = timestamp;

    if (Number.isFinite(frameTimeMs) && frameTimeMs > 0) {
      appendFrameTime(frameTimeMs);
      lastFrameTimeMs = frameTimeMs;
      sessionActiveMs += frameTimeMs;
    } else {
      invalidSampleCount += 1;
    }
  }

  schedule();
}

function resetSession(): void {
  sessionFrameCount = 0;
  lastTimestamp = null;
  lastFrameTimeMs = null;
  sessionActiveMs = 0;
  invalidSampleCount = 0;
  sessionStartedAtIso = new Date().toISOString();
  render();
  schedule();
}

function pause(): void {
  if (userPaused) return;
  userPaused = true;

  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }

  lastTimestamp = null;
  render();
}

function resume(): void {
  if (!userPaused) return;
  userPaused = false;
  lastTimestamp = null;
  render();
  schedule();
}

function onButton(button: HTMLButtonElement, handler: () => void): void {
  button.type = "button";
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    handler();
  });
}

function mount(): void {
  document.removeEventListener("DOMContentLoaded", onDomContentLoaded);
  if (window.top !== window.self || document.getElementById(ROOT_ID)) return;

  const mountTarget = document.body || document.documentElement;
  if (!mountTarget) return;

  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.setAttribute("data-framebench", "");
  host.style.cssText =
    "all: initial; position: fixed !important; top: 12px !important; right: 12px !important; z-index: 2147483647 !important;";

  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    .panel {
      box-sizing: border-box;
      width: 320px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 24px);
      overflow: auto;
      padding: 10px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 8px;
      background: rgba(20, 20, 20, 0.94);
      color: #fff;
      font: 12px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.35);
    }
    .panel * { box-sizing: border-box; }
    h2 { margin: 0; font-size: 14px; line-height: 1.2; }
    .status { margin: 4px 0 8px; color: #b9b9b9; }
    .metrics { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; margin: 0 0 8px; }
    .metrics dt { color: #c8c8c8; }
    .metrics dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; }
    button {
      padding: 4px 8px;
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 4px;
      background: #303030;
      color: #fff;
      font: inherit;
      cursor: pointer;
    }
    button:hover { background: #3a3a3a; }
    button:focus-visible { outline: 2px solid #8ec8ff; outline-offset: 2px; }
  `;

  const panel = el("section", "panel");
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Framebench frame time benchmark");

  const title = el("h2", null, "Framebench");
  statusElement = el("p", "status", "measuring") as HTMLParagraphElement;

  const metricRows: [string, string][] = [
    ["Current frame time", "currentFrameTimeMs"],
    ["Current FPS", "currentFps"],
    ["Rolling FPS", "rollingFps"],
    ["Rolling mean frame", "rollingMeanFrameTimeMs"],
    ["Rolling p50", "rollingP50FrameTimeMs"],
    ["Rolling p95", "rollingP95FrameTimeMs"],
    ["Rolling p99", "rollingP99FrameTimeMs"],
    ["Session frames", "sessionSampleCount"],
    ["Session FPS", "sessionFps"],
    ["Session mean", "sessionMeanFrameTimeMs"],
    ["Session min", "sessionMinFrameTimeMs"],
    ["Session max", "sessionMaxFrameTimeMs"],
    ["Session p50", "sessionP50FrameTimeMs"],
    ["Session p95", "sessionP95FrameTimeMs"],
    ["Session p99", "sessionP99FrameTimeMs"],
    [`Over ${LONG_FRAME_MS} ms`, "longFrameCount"],
    ["Active time", "sessionActiveMs"],
  ];

  const metrics = el("dl", "metrics");
  metricElements = {};

  for (const [label, key] of metricRows) {
    const name = el("dt", null, label);
    const value = el("dd", null, "—");
    value.dataset.metric = key;
    metrics.append(name, value);
    metricElements[key] = value;
  }

  const actions = el("div", "actions");
  pauseButton = el("button", null, "Pause") as HTMLButtonElement;
  const resetButton = el("button", null, "Reset") as HTMLButtonElement;
  const exportButton = el("button", null, "Export JSON") as HTMLButtonElement;

  onButton(pauseButton, () => {
    if (userPaused) resume();
    else pause();
  });
  onButton(resetButton, resetSession);
  onButton(exportButton, exportSession);

  actions.append(pauseButton, resetButton, exportButton);
  panel.append(title, statusElement, metrics, actions);
  shadow.append(style, panel);
  mountTarget.appendChild(host);

  resetSession();
  renderTimer = window.setInterval(render, RENDER_INTERVAL_MS);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("pageshow", onPageShow);
}

function unmount(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }

  if (renderTimer !== null) {
    window.clearInterval(renderTimer);
    renderTimer = null;
  }

  document.removeEventListener("visibilitychange", onVisibilityChange);
  window.removeEventListener("pagehide", onPageHide);
  window.removeEventListener("pageshow", onPageShow);
  document.removeEventListener("DOMContentLoaded", onDomContentLoaded);

  document.getElementById(ROOT_ID)?.remove();
  sessionFrameCount = 0;
  lastTimestamp = null;
  lastFrameTimeMs = null;
  sessionActiveMs = 0;
  invalidSampleCount = 0;
  sessionStartedAtIso = "";
  userPaused = false;
  pauseButton = null;
  statusElement = null;
  metricElements = {};
}

function exportSession(): void {
  const sessionSummary = summarize(recordedFrames(), LONG_FRAME_MS);
  const rollingSummary = summarize(rollingFrames(), LONG_FRAME_MS);
  const payload = {
    schema: "framebench-session-v1",
    startedAt: sessionStartedAtIso,
    exportedAt: new Date().toISOString(),
    domain: normalizeHostname(location.hostname),
    path: location.pathname,
    userAgent: navigator.userAgent,
    rollingWindowFrames: ROLLING_WINDOW_FRAMES,
    longFrameThresholdMs: LONG_FRAME_MS,
    frameTimesMs: Array.from(recordedFrames()),
    rollingSummary,
    sessionSummary,
    sessionActiveMs,
    invalidSampleCount,
  };

  downloadJson(payload);
}

function downloadJson(payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const safeHostname = normalizeHostname(location.hostname).replace(/[^a-z0-9.-]+/g, "-") || "page";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

  anchor.href = url;
  anchor.download = `framebench-${safeHostname}-${timestamp}.json`;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  (document.body || document.documentElement).appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

function formatMs(value: number | null): string {
  const formatted = formatNumber(value, 2);
  return formatted === "—" ? formatted : `${formatted} ms`;
}

function formatFps(value: number | null): string {
  const formatted = formatNumber(value, 1);
  return formatted === "—" ? formatted : `${formatted} fps`;
}

function formatDuration(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value < 1000) return `${value.toFixed(0)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

function onVisibilityChange(): void {
  lastTimestamp = null;

  if (document.hidden) {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    render();
  } else {
    schedule();
    render();
  }
}

function onPageHide(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastTimestamp = null;
}

function onPageShow(): void {
  lastTimestamp = null;
  schedule();
  render();
}

function onDomContentLoaded(): void {
  mount();
}

type FramebenchGlobal = typeof globalThis & {
  FramebenchInstance?: boolean;
  browser?: typeof chrome;
  chrome?: typeof chrome;
};

const extensionGlobal = globalThis as FramebenchGlobal;

if (window.top === window.self && !extensionGlobal.FramebenchInstance) {
  extensionGlobal.FramebenchInstance = true;

  const extensionApi = extensionGlobal.browser || extensionGlobal.chrome;
  if (extensionApi?.runtime?.onMessage) {
    extensionApi.runtime.onMessage.addListener((message: unknown) => {
      const type = (message as { type?: unknown } | null)?.type;
      if (type === "framebench:mount") {
        mount();
        return;
      }
      if (type === "framebench:unmount") {
        unmount();
        return;
      }
      return false;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onDomContentLoaded);
  } else {
    mount();
  }
}
