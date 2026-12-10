import { DOMAINS_KEY, matchPatterns, normalizeDomain } from "./domain-utils";

const addCurrentDomainButton = document.getElementById("addCurrentDomain") as HTMLButtonElement;
const addDomainForm = document.getElementById("addDomainForm") as HTMLFormElement;
const domainInput = document.getElementById("domainInput") as HTMLInputElement;
const statusElement = document.getElementById("status") as HTMLParagraphElement;
const domainList = document.getElementById("domainList") as HTMLUListElement;

type FramebenchGlobal = typeof globalThis & {
  browser?: typeof chrome;
  chrome?: typeof chrome;
};

const api = ((globalThis as FramebenchGlobal).browser || (globalThis as FramebenchGlobal).chrome) as typeof chrome;

function setStatus(message: string): void {
  statusElement.textContent = message;
}

function errorMessage(error: unknown): string {
  return error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
}

async function readDomains(): Promise<string[]> {
  const stored = await api.storage.local.get(DOMAINS_KEY);
  const value = stored[DOMAINS_KEY];
  if (!Array.isArray(value)) return [];

  return [...new Set(value.map((item: unknown) => normalizeDomain(item)).filter(Boolean) as string[])].sort();
}

async function renderDomains(): Promise<void> {
  let domains: string[] = [];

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

async function queryCurrentDomain(): Promise<string | null> {
  try {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const currentUrl = tabs[0]?.url;
    if (!currentUrl) return null;

    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return normalizeDomain(parsed.hostname);
  } catch {
    return null;
  }
}

async function requestAndAdd(rawDomain: unknown): Promise<void> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    setStatus("Enter a valid domain.");
    return;
  }

  let granted = false;

  try {
    granted = await api.permissions.request({ origins: matchPatterns(domain) });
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

async function removeDomain(domain: string): Promise<void> {
  try {
    await api.runtime.sendMessage({ type: "framebench:remove-domain", domain });
    setStatus(`Removed ${domain}`);
    await renderDomains();
  } catch (error) {
    setStatus(errorMessage(error));
  }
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

if (api.storage?.onChanged) {
  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[DOMAINS_KEY]) renderDomains();
  });
}

renderDomains().catch((error: unknown) => setStatus(errorMessage(error)));
