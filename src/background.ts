import { api } from "./browser-api";
import { addDomain, removeDomain, syncRegistrations } from "./domain-manager";

function report(error: unknown): void {
  console.error("Framebench:", error);
}

function syncSafely(): void {
  syncRegistrations().catch(report);
}

api.runtime.onMessage.addListener((message: unknown) => {
  const runtimeMessage = message as { type?: string; domain?: unknown } | null;
  if (!runtimeMessage || typeof runtimeMessage.type !== "string") return false;
  if (runtimeMessage.type === "framebench:add-domain") return addDomain(runtimeMessage.domain);
  if (runtimeMessage.type === "framebench:remove-domain")
    return removeDomain(runtimeMessage.domain);
  if (runtimeMessage.type === "framebench:sync") return syncRegistrations();
  return false;
});

api.runtime.onInstalled.addListener(syncSafely);

if (api.runtime.onStartup) api.runtime.onStartup.addListener(syncSafely);
if (api.permissions?.onAdded) api.permissions.onAdded.addListener(syncSafely);
if (api.permissions?.onRemoved) api.permissions.onRemoved.addListener(syncSafely);
