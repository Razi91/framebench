import { api, extensionGlobal } from "./browser-api";
import {
  createOverlay,
  LONG_FRAME_MS,
  renderOverlay,
  RENDER_INTERVAL_MS,
  ROLLING_WINDOW_FRAMES,
  ROOT_ID,
  SESSION_FRAMES_CAPACITY,
} from "./overlay";
import { exportSession as exportSessionData } from "./session-export";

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

function recordedFrames(): Float64Array {
  return sessionFrameTimes.subarray(0, sessionFrameCount);
}

function rollingFrames(): Float64Array {
  return sessionFrameTimes.subarray(
    Math.max(0, sessionFrameCount - ROLLING_WINDOW_FRAMES),
    sessionFrameCount,
  );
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
  renderOverlay({
    recordedFrames: recordedFrames(),
    rollingFrames: rollingFrames(),
    lastFrameTimeMs,
    sessionActiveMs,
    documentHidden: document.hidden,
    userPaused,
    metricElements,
    pauseButton,
    statusElement,
  });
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

function mount(): void {
  document.removeEventListener("DOMContentLoaded", onDomContentLoaded);
  if (window.top !== window.self || document.getElementById(ROOT_ID)) return;

  const mountTarget = document.body || document.documentElement;
  if (!mountTarget) return;

  const createdOverlay = createOverlay({
    onTogglePause: () => {
      if (userPaused) resume();
      else pause();
    },
    onReset: resetSession,
    onExport: exportSession,
  });

  statusElement = createdOverlay.statusElement;
  pauseButton = createdOverlay.pauseButton;
  metricElements = createdOverlay.metricElements;
  mountTarget.appendChild(createdOverlay.host);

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
  exportSessionData({
    startedAtIso: sessionStartedAtIso,
    recordedFrames: recordedFrames(),
    rollingFrames: rollingFrames(),
    rollingWindowFrames: ROLLING_WINDOW_FRAMES,
    longFrameThresholdMs: LONG_FRAME_MS,
    sessionActiveMs,
    invalidSampleCount,
  });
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

if (window.top === window.self && !extensionGlobal.FramebenchInstance) {
  extensionGlobal.FramebenchInstance = true;

  if (api?.runtime?.onMessage) {
    api.runtime.onMessage.addListener((message: unknown) => {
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
