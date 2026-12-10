if (typeof importScripts === "function" && typeof globalThis.FramebenchDomains === "undefined") {
  importScripts("domain-utils.js");
}

(function () {
  const api = globalThis.browser || globalThis.chrome;
  const domainsApi = globalThis.FramebenchDomains;
  const SCRIPT_ID_PREFIX = "framebench-domain-";
  const CONTENT_SCRIPT_FILES = ["frame-stats.js", "content.js"];

  let syncQueue = Promise.resolve();

  function report(error) {
    console.error("Framebench:", error);
  }

  function scriptId(domain) {
    return `${SCRIPT_ID_PREFIX}${domain}`;
  }

  function normalizedDomains(value) {
    if (!Array.isArray(value)) return [];

    const normalized = value.map((item) => domainsApi.normalizeDomain(item)).filter(Boolean);
    return [...new Set(normalized)].sort();
  }

  async function readDomains() {
    const stored = await api.storage.local.get(domainsApi.DOMAINS_KEY);
    return normalizedDomains(stored[domainsApi.DOMAINS_KEY]);
  }

  async function writeDomains(domains) {
    await api.storage.local.set({ [domainsApi.DOMAINS_KEY]: normalizedDomains(domains) });
  }

  function contentScriptForDomain(domain) {
    return {
      id: scriptId(domain),
      matches: domainsApi.matchPatterns(domain),
      js: CONTENT_SCRIPT_FILES.slice(),
      runAt: "document_idle",
      allFrames: false,
      persistAcrossSessions: true,
    };
  }

  async function hasPermission(domain) {
    try {
      return await api.permissions.contains({ origins: domainsApi.matchPatterns(domain) });
    } catch {
      return false;
    }
  }

  async function queryMatchingTabs(domain) {
    try {
      return await api.tabs.query({ url: domainsApi.matchPatterns(domain) });
    } catch {
      return [];
    }
  }

  async function sendTabMessage(tab, type) {
    if (tab.id === undefined || tab.id === null) return;

    try {
      await api.tabs.sendMessage(tab.id, { type });
    } catch {}
  }

  async function unmountDomainTabs(domain) {
    const tabs = await queryMatchingTabs(domain);
    await Promise.all(tabs.map((tab) => sendTabMessage(tab, "framebench:unmount")));
  }

  async function injectIntoMatchingTabs(domain) {
    const tabs = await queryMatchingTabs(domain);

    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined || tab.id === null) return;

        try {
          await api.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_SCRIPT_FILES });
        } catch {}

        await sendTabMessage(tab, "framebench:mount");
      }),
    );
  }

  async function syncRegistrationsNow() {
    if (!api.scripting) return;

    const domainList = await readDomains();
    const permissionChecks = await Promise.all(domainList.map((domain) => hasPermission(domain)));
    const permittedDomains = domainList.filter((_, index) => permissionChecks[index]);
    const permittedIds = new Set(permittedDomains.map(scriptId));

    const registered = await api.scripting.getRegisteredContentScripts();
    const ownScripts = registered.filter((script) => script.id.startsWith(SCRIPT_ID_PREFIX));
    const ownIds = new Set(ownScripts.map((script) => script.id));
    const staleIds = ownScripts.filter((script) => !permittedIds.has(script.id)).map((script) => script.id);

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

  function syncRegistrations() {
    syncQueue = syncQueue.then(syncRegistrationsNow, syncRegistrationsNow);
    return syncQueue;
  }

  async function addDomain(rawDomain) {
    const domain = domainsApi.normalizeDomain(rawDomain);
    if (!domain) throw new Error("Invalid domain");

    const currentDomains = await readDomains();
    if (!currentDomains.includes(domain)) {
      await writeDomains([...currentDomains, domain]);
    }

    await syncRegistrations();
    await injectIntoMatchingTabs(domain);
    return domain;
  }

  async function removeDomain(rawDomain) {
    const domain = domainsApi.normalizeDomain(rawDomain);
    if (!domain) return null;

    await unmountDomainTabs(domain);

    const currentDomains = await readDomains();
    await writeDomains(currentDomains.filter((item) => item !== domain));
    await syncRegistrations();

    try {
      await api.permissions.remove({ origins: domainsApi.matchPatterns(domain) });
    } catch {}

    return domain;
  }

  api.runtime.onMessage.addListener((message) => {
    if (!message || typeof message.type !== "string") return false;
    if (message.type === "framebench:add-domain") return addDomain(message.domain);
    if (message.type === "framebench:remove-domain") return removeDomain(message.domain);
    if (message.type === "framebench:sync") return syncRegistrations();
    return false;
  });

  api.runtime.onInstalled.addListener(() => {
    syncRegistrations().catch(report);
  });

  if (api.runtime.onStartup) {
    api.runtime.onStartup.addListener(() => {
      syncRegistrations().catch(report);
    });
  }

  if (api.permissions && api.permissions.onAdded) {
    api.permissions.onAdded.addListener(() => {
      syncRegistrations().catch(report);
    });
  }

  if (api.permissions && api.permissions.onRemoved) {
    api.permissions.onRemoved.addListener(() => {
      syncRegistrations().catch(report);
    });
  }
})();
