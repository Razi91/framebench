import { summarize } from "./frame-stats";

type SessionExportInput = {
  startedAtIso: string;
  recordedFrames: Float64Array;
  rollingFrames: Float64Array;
  rollingWindowFrames: number;
  longFrameThresholdMs: number;
  sessionActiveMs: number;
  invalidSampleCount: number;
};

function normalizeHostname(hostname: string | null): string {
  return String(hostname || "")
    .toLowerCase()
    .replace(/\.$/, "");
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

export function exportSession(input: SessionExportInput): void {
  const sessionSummary = summarize(input.recordedFrames, input.longFrameThresholdMs);
  const rollingSummary = summarize(input.rollingFrames, input.longFrameThresholdMs);

  downloadJson({
    schema: "framebench-session-v1",
    startedAt: input.startedAtIso,
    exportedAt: new Date().toISOString(),
    domain: normalizeHostname(location.hostname),
    path: location.pathname,
    userAgent: navigator.userAgent,
    rollingWindowFrames: input.rollingWindowFrames,
    longFrameThresholdMs: input.longFrameThresholdMs,
    frameTimesMs: Array.from(input.recordedFrames),
    rollingSummary,
    sessionSummary,
    sessionActiveMs: input.sessionActiveMs,
    invalidSampleCount: input.invalidSampleCount,
  });
}
