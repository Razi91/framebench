(function (root) {
  function normalizeDomain(input) {
    if (typeof input !== "string") return null;

    let value = input.trim().toLowerCase();
    if (!value) return null;
    if (value.startsWith("*.")) value = value.slice(2);

    let url;

    try {
      if (/^https?:\/\//i.test(value)) {
        url = new URL(value);
      } else {
        if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return null;
        url = new URL(`http://${value}`);
      }
    } catch {
      return null;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    let hostname = url.hostname.toLowerCase();
    if (hostname.startsWith("*.")) hostname = hostname.slice(2);
    hostname = hostname.replace(/\.$/, "");

    if (!hostname || hostname.includes("*") || hostname.includes(":")) return null;
    if (hostname.includes("[") || hostname.includes("]")) return null;
    if (hostname === "localhost") return hostname;
    if (hostname.length > 253) return null;

    const labels = hostname.split(".");
    const validLabel = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

    if (labels.some((label) => !label || label.length > 63 || !validLabel.test(label))) return null;

    return hostname;
  }

  function matchPatterns(domain) {
    return [`*://${domain}/*`];
  }

  root.FramebenchDomains = {
    DOMAINS_KEY: "domains",
    normalizeDomain,
    matchPatterns,
  };
})(globalThis);
