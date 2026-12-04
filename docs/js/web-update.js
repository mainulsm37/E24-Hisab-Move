/* E24 Web Auto Update — checks the deployed version without interrupting active work. */
(() => {
  "use strict";
  const scriptUrl = document.currentScript && document.currentScript.src;
  if (!scriptUrl) return;
  const versionUrl = new URL("../version.json", scriptUrl);
  let currentVersion = "";

  async function readVersion() {
    const url = new URL(versionUrl.href);
    url.searchParams.set("_", String(Date.now()));
    const response = await fetch(url.href, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" }
    });
    if (!response.ok) throw new Error("Version check failed");
    const data = await response.json();
    if (!data || typeof data.version !== "string" || !data.version.trim()) {
      throw new Error("Invalid version metadata");
    }
    return data;
  }

  function showUpdate(data) {
    if (document.getElementById("e24-web-update-banner")) return;
    const banner = document.createElement("section");
    banner.id = "e24-web-update-banner";
    banner.setAttribute("role", "status");
    banner.style.cssText = [
      "position:fixed",
      "left:12px",
      "right:12px",
      "bottom:calc(78px + env(safe-area-inset-bottom, 0px))",
      "z-index:100000",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:12px",
      "padding:12px 14px",
      "border-radius:12px",
      "background:#087a35",
      "color:#fff",
      "box-shadow:0 4px 18px rgba(0,0,0,.22)",
      "font:500 14px/1.4 system-ui,sans-serif"
    ].join(";");
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = "E24 Hisab-এর নতুন আপডেট এসেছে";
    title.style.display = "block";
    copy.appendChild(title);
    if (data.releaseNotes) {
      const note = document.createElement("span");
      note.textContent = String(data.releaseNotes);
      note.style.display = "block";
      note.style.fontSize = "12px";
      copy.appendChild(note);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "আপডেট";
    button.style.cssText = "flex:0 0 auto;border:0;border-radius:8px;padding:9px 13px;background:#fff;color:#087a35;font-weight:700";
    button.addEventListener("click", () => window.location.reload());
    banner.append(copy, button);
    document.body.appendChild(banner);
  }

  async function checkForUpdate() {
    try {
      const data = await readVersion();
      if (!currentVersion) {
        currentVersion = data.version;
        return;
      }
      if (data.version !== currentVersion) showUpdate(data);
    } catch (_) {
      // A temporary network failure must never interrupt ledger use.
    }
  }

  readVersion()
    .then(data => { currentVersion = data.version; })
    .catch(() => {});
  window.setInterval(checkForUpdate, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdate();
  });
})();
