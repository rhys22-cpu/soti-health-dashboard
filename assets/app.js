const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const STATUS_URL = "status.json";

function text(value, fallback = "Not available") {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

function formatDate(value) {
  if (!value) return "Not reported";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderCounts(targetId, values, emptyMessage, alphabetical = false) {
  const target = document.getElementById(targetId);
  target.replaceChildren();
  const entries = Object.entries(values || {}).sort((a, b) => alphabetical
    ? a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: "base" })
    : b[1] - a[1]);
  if (!entries.length) {
    target.append(element("p", "empty-state", emptyMessage));
    return;
  }
  entries.slice(0, 12).forEach(([name, count]) => {
    const row = element("div", "compact-row");
    row.append(element("span", "", name), element("span", "", Number(count).toLocaleString()));
    target.append(row);
  });
}

function renderAdvisories(advisories, version, source) {
  const list = document.getElementById("advisory-list");
  list.replaceChildren();
  document.getElementById("advisory-count").textContent = String(advisories.length);
  const pill = document.getElementById("advisory-pill");
  const scanComplete = source?.status === "ok";
  pill.textContent = !scanComplete ? "Scan unavailable" : advisories.length ? `${advisories.length} active` : "No active threats";
  pill.dataset.state = !scanComplete ? "unknown" : advisories.length ? "near-eol" : "supported";
  if (!scanComplete) {
    list.append(element("p", "empty-state", "Threat scan incomplete; check scan coverage."));
    return;
  }
  if (!advisories.length) {
    list.append(element("p", "empty-state", `No active threats relevant to MobiControl Server ${text(version)}.`));
    return;
  }
  advisories.slice(0, 25).forEach((item) => {
    const card = element("article", "advisory");
    const top = element("div", "advisory-top");
    const title = element("span", "advisory-title", text(item.cve, item.title || "Security notification"));
    const level = text(item.severity, "Unspecified").toLowerCase();
    const severity = element("span", "severity", text(item.severity, "Unspecified"));
    severity.dataset.level = level;
    top.append(title, severity);
    card.append(top);
    const meta = element("div", "advisory-meta");
    [item.product, item.versionInformation, item.publishedDate].filter(Boolean).forEach((value) => meta.append(element("span", "", value)));
    if (item.url) {
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Source";
      meta.append(link);
    }
    if (meta.childElementCount) card.append(meta);
    list.append(card);
  });
  if (advisories.length > 25) list.append(element("p", "empty-state", `Showing 25 of ${advisories.length} advisories.`));
}

function renderAndroidSupport(items) {
  const target = document.getElementById("android-platform-support");
  target.replaceChildren();
  if (!items.length) {
    target.append(element("p", "empty-state", "No Android versions are out of date or due for end of support within the next year."));
    return;
  }
  items.forEach((item) => {
    const row = element("div", "lifecycle-row");
    const header = element("div", "advisory-top");
    header.append(element("span", "lifecycle-name", text(item.osVersion)));
    const stateLabel = item.statusCode === "eol"
      ? "End of Life"
      : item.daysRemaining < 90
        ? "Critical"
        : item.daysRemaining < 180
          ? "Near End of Life"
          : "Due within 1 year";
    const state = element("span", "status-tag", stateLabel);
    state.dataset.state = item.statusCode === "eol" ? "eol" : item.daysRemaining < 90 ? "critical" : "near-eol";
    header.append(state);
    row.append(header);
    row.append(element("div", "lifecycle-dates", `${Number(item.deviceCount).toLocaleString()} device(s) · End of support ${formatDate(item.endOfSupport)}`));
    target.append(row);
  });
}

function renderServiceHealth(health, source) {
  const target = document.getElementById("service-health");
  target.replaceChildren();
  const pill = document.getElementById("service-health-pill");
  if (source?.status !== "ok" || health?.status === "unknown") {
    pill.textContent = "Scan unavailable";
    pill.dataset.state = "unknown";
    target.append(element("p", "empty-state", "Service health could not be verified; check scan coverage."));
    return;
  }

  const broken = health.brokenServices || [];
  if (!broken.length) {
    pill.textContent = "All services green";
    pill.dataset.state = "supported";
    target.append(element("p", "empty-state", `All ${Number(health.serviceCount || 0).toLocaleString()} external services are healthy.`));
    return;
  }

  pill.textContent = `${broken.length} broken`;
  pill.dataset.state = "eol";
  broken.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((service) => {
    const row = element("div", "lifecycle-row");
    const header = element("div", "advisory-top");
    header.append(element("span", "lifecycle-name", text(service.name)));
    const state = element("span", "status-tag", text(service.status, "Broken"));
    state.dataset.state = "eol";
    header.append(state);
    row.append(header);
    if (service.details) row.append(element("div", "lifecycle-dates", service.details));
    target.append(row);
  });
}

function renderOsLifecycle(items) {
  const target = document.getElementById("os-lifecycle");
  target.replaceChildren();
  if (!items.length) {
    const cell = element("td", "empty-state", "No device OS lifecycle data available.");
    cell.colSpan = 4;
    const row = document.createElement("tr");
    row.append(cell);
    target.append(row);
    return;
  }
  items.forEach((item) => {
    const row = document.createElement("tr");
    [item.osVersion, Number(item.deviceCount).toLocaleString()].forEach((value) => row.append(element("td", "", text(value))));
    const stateCell = document.createElement("td");
    const state = element("span", "status-tag", text(item.status, "Unknown"));
    state.dataset.state = item.statusCode || "unknown";
    stateCell.append(state);
    row.append(stateCell, element("td", "", formatDate(item.endOfSupport)));
    target.append(row);
  });
  const count = items.reduce((sum, item) => sum + Number(item.deviceCount || 0), 0);
  document.getElementById("os-summary-pill").textContent = `${count.toLocaleString()} devices`;
}

function render(status) {
  const overall = status.overallStatus || "unknown";
  const healthCard = document.getElementById("health-card");
  healthCard.dataset.status = overall;
  const labels = {
    green: ["Healthy", "No known lifecycle or source issues were detected."],
    amber: ["Attention Required", "Review near-EOL items or incomplete scan coverage."],
    red: ["Action Required", "Critical findings, expired support, or source failures need review."],
    unknown: ["Status unavailable", "Run the GitHub Actions scan to publish health data."]
  };
  const [title, detail] = labels[overall] || labels.unknown;
  document.getElementById("health-title").textContent = title;
  document.getElementById("health-detail").textContent = status.overallSummary || detail;
  document.getElementById("last-checked").textContent = formatDate(status.lastChecked);
  document.getElementById("last-checked").dateTime = status.lastChecked || "";
  document.getElementById("device-count").textContent = Number(status.deviceCount || 0).toLocaleString();
  document.getElementById("mobicontrol-version").textContent = text(status.mobiControlVersion, "Not reported");
  document.getElementById("eol-count").textContent = Number(status.eolDeviceCount || 0).toLocaleString();

  renderAdvisories(
    status.vulnerabilities || [],
    status.mobiControlVersion,
    status.sources?.securityNotifications
  );
  renderAndroidSupport(status.androidPlatformSupport || []);
  renderServiceHealth(status.serviceHealth, status.sources?.externalServices);
  renderOsLifecycle(status.deviceOsLifecycle || []);
  renderCounts("os-summary", status.deviceSummary, "No inventory data.", true);
  renderCounts("manufacturer-summary", status.manufacturerSummary, "No inventory data.");
  renderCounts("model-summary", status.modelSummary, "No inventory data.");

  const sources = Object.entries(status.sources || {});
  const sourceLabel = sources.length
    ? sources.map(([name, source]) => `${name}: ${source.status}`).join(" · ")
    : "Source scan details are not available.";
  document.getElementById("source-status").textContent = sourceLabel;
  const errors = sources.flatMap(([name, source]) => [
    source.error ? `${name}: ${source.error}` : "",
    ...(source.mappingWarnings || []).map((warning) => `${name}: ${warning}`)
  ]).filter(Boolean);
  const errorNode = document.getElementById("scan-error");
  errorNode.hidden = errors.length === 0;
  errorNode.textContent = errors.join(" · ");
}

async function loadStatus() {
  try {
    const response = await fetch(`${STATUS_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Status file request failed (${response.status}).`);
    render(await response.json());
  } catch (error) {
    document.getElementById("health-card").dataset.status = "unknown";
    document.getElementById("health-title").textContent = "Status unavailable";
    document.getElementById("health-detail").textContent = error.message;
    document.getElementById("source-status").textContent = "Could not load status.json.";
  }
}

loadStatus();
window.setInterval(loadStatus, REFRESH_INTERVAL_MS);
