import { summarize } from "./frame-stats";

export const ROOT_ID = "framebench-overlay";
export const ROLLING_WINDOW_FRAMES = 3000;
export const RENDER_INTERVAL_MS = 1000;
export const LONG_FRAME_MS = 50;
export const SESSION_FRAMES_CAPACITY = 1_000_000;

const METRIC_ROWS: [string, string][] = [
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

const OVERLAY_STYLE = `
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

export type OverlayRenderContext = {
  recordedFrames: Float64Array;
  rollingFrames: Float64Array;
  lastFrameTimeMs: number | null;
  sessionActiveMs: number;
  documentHidden: boolean;
  userPaused: boolean;
  metricElements: Record<string, HTMLElement>;
  pauseButton: HTMLButtonElement | null;
  statusElement: HTMLParagraphElement | null;
};

export function renderOverlay(context: OverlayRenderContext): void {
  if (!context.statusElement || !context.pauseButton) return;

  const sessionSummary = summarize(context.recordedFrames, LONG_FRAME_MS);
  const rollingSummary = summarize(context.rollingFrames, LONG_FRAME_MS);
  const currentFps = context.lastFrameTimeMs === null ? null : 1000 / context.lastFrameTimeMs;

  const state = context.documentHidden ? "hidden" : context.userPaused ? "paused" : "measuring";
  context.statusElement.textContent = state;
  context.pauseButton.textContent = context.userPaused ? "Resume" : "Pause";

  const values: Record<string, string> = {
    currentFrameTimeMs: formatMs(context.lastFrameTimeMs),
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
    sessionActiveMs: formatDuration(context.sessionActiveMs),
  };

  for (const [key, value] of Object.entries(values)) {
    const metricElement = context.metricElements[key];
    if (metricElement) metricElement.textContent = value;
  }
}

export type OverlayDom = {
  host: HTMLDivElement;
  metricElements: Record<string, HTMLElement>;
  pauseButton: HTMLButtonElement;
  statusElement: HTMLParagraphElement;
};

function el(tag: string, className: string | null, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function onButton(button: HTMLButtonElement, handler: () => void): void {
  button.type = "button";
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    handler();
  });
}

export function createOverlay(handlers: {
  onTogglePause: () => void;
  onReset: () => void;
  onExport: () => void;
}): OverlayDom {
  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.setAttribute("data-framebench", "");
  host.style.cssText =
    "all: initial; position: fixed !important; top: 12px !important; right: 12px !important; z-index: 2147483647 !important;";

  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = OVERLAY_STYLE;

  const panel = el("section", "panel");
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Framebench frame time benchmark");

  const title = el("h2", null, "Framebench");
  const statusElement = el("p", "status", "measuring") as HTMLParagraphElement;

  const metrics = el("dl", "metrics");
  const metricElements: Record<string, HTMLElement> = {};

  for (const [label, key] of METRIC_ROWS) {
    const name = el("dt", null, label);
    const value = el("dd", null, "—");
    value.dataset.metric = key;
    metrics.append(name, value);
    metricElements[key] = value;
  }

  const actions = el("div", "actions");
  const pauseButton = el("button", null, "Pause") as HTMLButtonElement;
  const resetButton = el("button", null, "Reset") as HTMLButtonElement;
  const exportButton = el("button", null, "Export JSON") as HTMLButtonElement;

  onButton(pauseButton, handlers.onTogglePause);
  onButton(resetButton, handlers.onReset);
  onButton(exportButton, handlers.onExport);

  actions.append(pauseButton, resetButton, exportButton);
  panel.append(title, statusElement, metrics, actions);
  shadow.append(style, panel);

  return { host, metricElements, pauseButton, statusElement };
}
