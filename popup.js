(function () {
  const api = globalThis.browser || globalThis.chrome;
  const domainsApi = globalThis.FramebenchDomains;

  const addCurrentDomainButton = document.getElementById("addCurrentDomain");
  const addDomainForm = document.getElementById("addDomainForm");
  const domainInput = document.getElementById("domainInput");
  const statusElement = document.getElementById("status");
  const domainList = document.getElementById("domainList");

  function setStatus(message) {
    statusElement.textContent = message;
  }

  async function readDomains() {
    const stored = await api.storage.local.get(domainsApi.DOMAINS_KEY);
    const value = stored[domainsApi.DOMAINS_KEY];
    if (!Array.isArray(value)) return [];

    return [...new Set(value.map((item) => domainsApi.normalizeDomain(item)).filter(Boolean))].sort();
  }

  async function renderDomains() {
    let domains = [];

    try {
      domains = await readDomains();
    } catch (error) {
      setStatus(errorMessage(error));
      return;
    }

    domainList.replaceChildren();

    if (!domains.length) {
      const emptyItem = document.createElement("li");
      emptyItem.className = "empty";
      emptyItem.textContent = "No domains added";
      domainList.appendChild(emptyItem);
      return;
    }

    for (const domain of domains) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      const removeButton = document.createElement("button");

      label.textContent = domain;
      removeButton.type = "button";
      removeButton.textContent = "Remove";
      removeButton.setAttribute("aria-label", `Remove ${domain}`);
      removeButton.addEventListener("click", () => removeDomain(domain));

      item.append(label, removeButton);
      domainList.appendChild(item);
    }
  }

  async function queryCurrentDomain() {
    try {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      const currentUrl = tabs[0] && tabs[0].url;
      if (!currentUrl) return null;

      const parsed = new URL(currentUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return domainsApi.normalizeDomain(parsed.hostname);
    } catch {
      return null;
    }
  }

  async function requestAndAdd(rawDomain) {
    const domain = domainsApi.normalizeDomain(rawDomain);
    if (!domain) {
      setStatus("Enter a valid domain.");
      return;
    }

    let granted = false;

    try {
      granted = await api.permissions.request({ origins: domainsApi.matchPatterns(domain) });
    } catch (error) {
      setStatus(errorMessage(error));
      return;
    }

    if (!granted) {
      setStatus(`Permission not granted for ${domain}`);
      return;
    }

    try {
      await api.runtime.sendMessage({ type: "framebench:add-domain", domain });
      domainInput.value = "";
      setStatus(`Added ${domain}`);
      await renderDomains();
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }

  async function removeDomain(domain) {
    try {
      await api.runtime.sendMessage({ type: "framebench:remove-domain", domain });
      setStatus(`Removed ${domain}`);
      await renderDomains();
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }

  function errorMessage(error) {
    return error && error.message ? error.message : String(error);
  }

  addDomainForm.addEventListener("submit", (event) => {
    event.preventDefault();
    requestAndAdd(domainInput.value);
  });

  addCurrentDomainButton.addEventListener("click", async () => {
    const domain = await queryCurrentDomain();
    if (!domain) {
      setStatus("The current page has no addable http(s) domain.");
      return;
    }
    await requestAndAdd(domain);
  });

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && changes[domainsApi.DOMAINS_KEY]) renderDomains();
    });
  }

  renderDomains();
})();
