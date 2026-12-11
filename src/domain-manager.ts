import { api } from "./browser-api";
import { DOMAINS_KEY, matchPatterns, normalizeDomain } from "./domain-utils";

const SCRIPT_ID_PREFIX = "framebench-domain-";
const CONTENT_SCRIPT_FILES = ["content.js"];

let syncQueue: Promise<void> = Promise.resolve();

function scriptId(domain: string): string {
  return `${SCRIPT_ID_PREFIX}${domain}`;
}

function normalizedDomains(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const normalized = value
    .map((item) => normalizeDomain(item))
    .filter((item): item is string => item !== null);
  return [...new Set(normalized)].sort();
}

async function readDomains(): Promise<string[]> {
  const stored = await api.storage.local.get(DOMAINS_KEY);
  return normalizedDomains(stored[DOMAINS_KEY]);
}

async function writeDomains(domains: string[]): Promise<void> {
  await api.storage.local.set({ [DOMAINS_KEY]: normalizedDomains(domains) });
}

function contentScriptForDomain(domain: string): chrome.scripting.RegisteredContentScript {
  return {
    id: scriptId(domain),
    matches: matchPatterns(domain),
    js: CONTENT_SCRIPT_FILES.slice(),
    runAt: "document_idle",
    allFrames: false,
    persistAcrossSessions: true,
  };
}

async function hasPermission(domain: string): Promise<boolean> {
  try {
    return await api.permissions.contains({ origins: matchPatterns(domain) });
  } catch {
    return false;
  }
}

async function queryMatchingTabs(domain: string): Promise<chrome.tabs.Tab[]> {
  try {
    return await api.tabs.query({ url: matchPatterns(domain) });
  } catch {
    return [];
  }
}

async function sendTabMessage(tab: chrome.tabs.Tab, type: string): Promise<void> {
  if (tab.id === undefined || tab.id === null) return;

  try {
    await api.tabs.sendMessage(tab.id, { type });
  } catch {}
}

async function unmountDomainTabs(domain: string): Promise<void> {
  const tabs = await queryMatchingTabs(domain);
  await Promise.all(tabs.map((tab) => sendTabMessage(tab, "framebench:unmount")));
}

async function injectIntoMatchingTabs(domain: string): Promise<void> {
  const tabs = await queryMatchingTabs(domain);

  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id === undefined || tab.id === null) return;

      try {
        await api.scripting.executeScript({
          target: { tabId: tab.id },
          files: CONTENT_SCRIPT_FILES,
        });
      } catch {}

      await sendTabMessage(tab, "framebench:mount");
    }),
  );
}

async function syncRegistrationsNow(): Promise<void> {
  if (!api.scripting) return;

  const domainList = await readDomains();
  const permissionChecks = await Promise.all(domainList.map((domain) => hasPermission(domain)));
  const permittedDomains = domainList.filter((_, index) => permissionChecks[index]);
  const permittedIds = new Set(permittedDomains.map(scriptId));

  const registered = await api.scripting.getRegisteredContentScripts();
  const ownScripts = registered.filter((script) => script.id.startsWith(SCRIPT_ID_PREFIX));
  const ownIds = new Set(ownScripts.map((script) => script.id));
  const staleIds = ownScripts
    .filter((script) => !permittedIds.has(script.id))
    .map((script) => script.id);

  if (staleIds.length) await api.scripting.unregisterContentScripts({ ids: staleIds });

  await Promise.all(
    permittedDomains.map((domain) => {
      const script = contentScriptForDomain(domain);
      if (ownIds.has(script.id) && !staleIds.includes(script.id)) {
        return api.scripting.updateContentScripts([script]);
      }
      return api.scripting.registerContentScripts([script]);
    }),
  );
}

export function syncRegistrations(): Promise<void> {
  syncQueue = syncQueue.then(syncRegistrationsNow, syncRegistrationsNow);
  return syncQueue;
}

export async function addDomain(rawDomain: unknown): Promise<string> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) throw new Error("Invalid domain");

  const currentDomains = await readDomains();
  if (!currentDomains.includes(domain)) {
    await writeDomains([...currentDomains, domain]);
  }

  await syncRegistrations();
  await injectIntoMatchingTabs(domain);
  return domain;
}

export async function removeDomain(rawDomain: unknown): Promise<string | null> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return null;

  await unmountDomainTabs(domain);

  const currentDomains = await readDomains();
  await writeDomains(currentDomains.filter((item) => item !== domain));
  await syncRegistrations();

  try {
    await api.permissions.remove({ origins: matchPatterns(domain) });
  } catch {}

  return domain;
}
