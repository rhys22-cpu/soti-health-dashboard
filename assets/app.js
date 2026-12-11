const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const STATUS_URL = "status.json";
const UNKNOWN_INVENTORY_VALUE = "Unknown / Unreported";

const modelFilters = { osVersion: null, manufacturer: null, mode: "all", search: "" };
let currentModelBreakdown = [];
let modelDataAvailable = false;

function text(value, fallback = "Not available") {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

function formatDate(value) {
  if (!value) return "Not reported";
  if (/^[A-Za-z]{3} \d{4}(?: \(.+\))?$/.test(String(value))) return String(value);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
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

function formatPercent(count, total) {
  if (!total) return "0.0%";
  const percentage = count / total * 100;
  if (count > 0 && percentage < 0.05) return "<0.1%";
  return `${percentage.toFixed(1)}%`;
}

function completeOsLifecycle(items, total) {
  const represented = items.reduce((sum, item) => sum + Number(item.deviceCount || 0), 0);
  const missing = Math.max(0, total - represented);
  return missing
    ? [...items, {
        osVersion: UNKNOWN_INVENTORY_VALUE,
        deviceCount: missing,
        status: UNKNOWN_INVENTORY_VALUE,
        statusCode: "unknown",
        endOfSupport: "TBC"
      }]
    : items;
}

function completeSummary(values, total) {
  const summary = { ...(values || {}) };
  const represented = Object.values(summary).reduce((sum, count) => sum + Number(count || 0), 0);
  const missing = Math.max(0, total - represented);
  if (missing) summary[UNKNOWN_INVENTORY_VALUE] = Number(summary[UNKNOWN_INVENTORY_VALUE] || 0) + missing;
  return summary;
}

function deriveFleetLifecycleSummary(items) {
  return items.reduce((summary, item) => {
    const key = item.statusCode === "supported"
      ? "supported"
      : item.statusCode === "eol"
        ? "eol"
        : ["critical", "near-eol"].includes(item.statusCode)
          ? "atRisk"
          : "unknown";
    summary[key] += Number(item.deviceCount || 0);
    return summary;
  }, { supported: 0, atRisk: 0, eol: 0, unknown: 0 });
}

function renderOsLifecycle(items, total) {
  const target = document.getElementById("os-lifecycle");
  target.replaceChildren();
  if (!items.length) {
    const cell = element("td", "empty-state", "No device OS lifecycle data available.");
    cell.colSpan = 5;
    const row = document.createElement("tr");
    row.append(cell);
    target.append(row);
    return;
  }
  items.forEach((item) => {
    const row = document.createElement("tr");
    const osCell = document.createElement("td");
    const osButton = element("button", "os-filter", text(item.osVersion));
    osButton.type = "button";
    osButton.dataset.osFilter = item.osVersion;
    osButton.setAttribute("aria-pressed", String(modelFilters.osVersion === item.osVersion));
    osButton.title = `Filter models by ${item.osVersion}`;
    osButton.addEventListener("click", () => {
      modelFilters.osVersion = modelFilters.osVersion === item.osVersion ? null : item.osVersion;
      refreshModelExplorer();
    });
    osCell.append(osButton);
    row.append(osCell, element("td", "", Number(item.deviceCount).toLocaleString()), element("td", "", formatPercent(item.deviceCount, total)));
    const stateCell = document.createElement("td");
    const state = element("span", "status-tag", text(item.status, "Unknown"));
    state.dataset.state = item.statusCode || "unknown";
    stateCell.append(state);
    row.append(stateCell, element("td", "", formatDate(item.endOfSupport)));
    target.append(row);
  });
  document.getElementById("os-summary-pill").textContent = `${Number(total).toLocaleString()} devices`;
}

function renderFleetLifecycle(summary, total) {
  const bar = document.getElementById("fleet-lifecycle-bar");
  const legend = document.getElementById("fleet-lifecycle-legend");
  bar.replaceChildren();
  legend.replaceChildren();
  const categories = [
    ["supported", "Supported"],
    ["atRisk", "Near / Critical"],
    ["eol", "End of Life"],
    ["unknown", "Unknown"]
  ];
  if (!total) {
    bar.append(element("p", "empty-state", "Fleet lifecycle data is not available yet."));
    return;
  }
  categories.forEach(([key, label]) => {
    const count = Number(summary?.[key] || 0);
    const segment = element("span", `bar-segment bar-${key}`);
    segment.style.width = `${count / total * 100}%`;
    segment.title = `${label}: ${count.toLocaleString()} (${formatPercent(count, total)})`;
    segment.setAttribute("aria-hidden", "true");
    if (count) bar.append(segment);

    const item = element("span", "legend-item");
    const dot = element("span", `legend-dot bar-${key}`);
    dot.setAttribute("aria-hidden", "true");
    item.append(dot, element("span", "", `${label}: ${count.toLocaleString()} (${formatPercent(count, total)})`));
    legend.append(item);
  });
}

function renderManufacturerBreakdown(values, total) {
  const target = document.getElementById("manufacturer-breakdown");
  target.replaceChildren();
  const entries = Object.entries(values || {}).sort((left, right) => right[1] - left[1]);
  if (!entries.length) {
    target.append(element("p", "empty-state", "Manufacturer data is not available yet."));
    return;
  }
  entries.forEach(([manufacturer, count]) => {
    const button = element("button", "manufacturer-filter");
    button.type = "button";
    button.dataset.manufacturerFilter = manufacturer;
    button.setAttribute("aria-pressed", String(modelFilters.manufacturer === manufacturer));
    const label = element("span", "manufacturer-label", manufacturer);
    const value = element("span", "manufacturer-value", `${Number(count).toLocaleString()} · ${formatPercent(count, total)}`);
    const track = element("span", "manufacturer-track");
    const fill = element("span", "manufacturer-fill");
    fill.style.width = `${Number(count) / total * 100}%`;
    track.append(fill);
    button.append(label, value, track);
    button.addEventListener("click", () => {
      modelFilters.manufacturer = modelFilters.manufacturer === manufacturer ? null : manufacturer;
      refreshModelExplorer();
    });
    target.append(button);
  });
}

function normalizeModelBreakdown(rows) {
  const grouped = new Map();
  rows.forEach((item) => {
    const key = JSON.stringify([item.model, item.manufacturer]);
    const group = grouped.get(key) || {
      model: item.model,
      manufacturer: item.manufacturer,
      deviceCount: 0,
      osBreakdown: new Map()
    };
    const osRows = Array.isArray(item.osBreakdown) ? item.osBreakdown : [item];
    osRows.forEach((os) => {
      const current = group.osBreakdown.get(os.osVersion) || {
        osVersion: os.osVersion,
        deviceCount: 0,
        lifecycleStatusCode: os.lifecycleStatusCode || item.lifecycleStatusCode
      };
      current.deviceCount += Number(os.deviceCount || 0);
      group.osBreakdown.set(os.osVersion, current);
      group.deviceCount += Number(os.deviceCount || 0);
    });
    grouped.set(key, group);
  });
  return [...grouped.values()].map(({ osBreakdown, ...item }) => ({
    ...item,
    osBreakdown: [...osBreakdown.values()]
  }));
}

function updateFilterButtonStates() {
  document.querySelectorAll("[data-os-filter]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.osFilter === modelFilters.osVersion));
  });
  document.querySelectorAll("[data-manufacturer-filter]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.manufacturerFilter === modelFilters.manufacturer));
  });
}

function renderActiveFilterPills() {
  const target = document.getElementById("active-filter-pills");
  target.replaceChildren();
  const filters = [
    ["manufacturer", "Manufacturer", modelFilters.manufacturer],
    ["osVersion", "OS", modelFilters.osVersion]
  ];
  filters.filter(([, , value]) => value).forEach(([key, label, value]) => {
    const pill = element("span", "active-filter-pill");
    const remove = element("button", "", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${label} filter: ${value}`);
    pill.append(element("span", "", `${label}: ${value}`), remove);
    remove.addEventListener("click", () => {
      modelFilters[key] = null;
      refreshModelExplorer();
    });
    target.append(pill);
  });
}

function refreshModelExplorer() {
  const target = document.getElementById("model-results");
  const summary = document.getElementById("model-filter-summary");
  updateFilterButtonStates();
  renderActiveFilterPills();
  const activeFilters = [
    modelFilters.osVersion,
    modelFilters.manufacturer
  ].filter(Boolean);
  summary.textContent = activeFilters.length ? `Filtered by ${activeFilters.join(" · ")}` : "All operating systems and manufacturers";

  const search = modelFilters.search.trim().toLocaleLowerCase();
  const items = currentModelBreakdown.map((item) => {
    const osBreakdown = item.osBreakdown.filter((os) => (
      (!modelFilters.osVersion || os.osVersion === modelFilters.osVersion)
      && (modelFilters.mode !== "eol" || os.lifecycleStatusCode === "eol")
    ));
    return {
      ...item,
      osBreakdown,
      deviceCount: osBreakdown.reduce((sum, os) => sum + Number(os.deviceCount || 0), 0)
    };
  }).filter((item) => item.deviceCount > 0
    && (!modelFilters.manufacturer || item.manufacturer === modelFilters.manufacturer)
    && (!search || `${item.model} ${item.manufacturer}`.toLocaleLowerCase().includes(search)))
    .sort((left, right) => right.deviceCount - left.deviceCount || left.model.localeCompare(right.model));
  target.replaceChildren();
  if (!modelDataAvailable) {
    target.append(element("p", "empty-state", "Model drill-down data will be available after the next inventory scan."));
    return;
  }
  if (!items.length) {
    target.append(element("p", "empty-state", "No device models match the selected filters."));
    return;
  }
  items.forEach((item) => {
    const row = element("div", "model-row");
    const details = element("div", "model-details");
    details.append(element("strong", "", `${item.model} · ${item.manufacturer}`));
    const badges = element("div", "os-breakdown-badges");
    item.osBreakdown
      .sort((left, right) => left.osVersion.localeCompare(right.osVersion, undefined, { numeric: true, sensitivity: "base" }))
      .forEach((os) => {
        const badge = element("span", "os-breakdown-badge", `${os.osVersion}: ${Number(os.deviceCount).toLocaleString()}`);
        badge.dataset.state = os.lifecycleStatusCode;
        badges.append(badge);
      });
    details.append(badges);
    row.append(details, element("span", "model-count", `${Number(item.deviceCount).toLocaleString()} total`));
    target.append(row);
  });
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
  const eolAndroidCount = (status.deviceOsLifecycle || [])
    .filter((item) => item.statusCode === "eol" && /^Android\b/i.test(item.osVersion))
    .reduce((sum, item) => sum + Number(item.deviceCount || 0), 0);
  const noActiveThreats = !(status.vulnerabilities || []).length;
  const healthSummary = noActiveThreats && eolAndroidCount
    ? eolAndroidCount === 1
      ? "1 device is running an End-of-Life Android version."
      : `${eolAndroidCount.toLocaleString()} devices are running End-of-Life Android versions.`
    : status.overallSummary || detail;
  document.getElementById("health-detail").textContent = healthSummary;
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
  renderServiceHealth(status.serviceHealth, status.sources?.externalServices);
  const totalDevices = Number(status.deviceCount || 0);
  const osLifecycle = completeOsLifecycle(status.deviceOsLifecycle || [], totalDevices);
  renderOsLifecycle(osLifecycle, totalDevices);
  renderFleetLifecycle(status.fleetLifecycleSummary || deriveFleetLifecycleSummary(osLifecycle), totalDevices);
  renderManufacturerBreakdown(completeSummary(status.manufacturerSummary, totalDevices), totalDevices);
  currentModelBreakdown = normalizeModelBreakdown(status.modelBreakdown || []);
  modelDataAvailable = Array.isArray(status.modelBreakdown);
  refreshModelExplorer();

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

  const diagnostics = status.inventoryDiagnostics?.devices || [];
  window.dashboardInventoryDiagnostics = diagnostics;
  const diagnosticsActions = document.getElementById("scan-diagnostics-actions");
  diagnosticsActions.hidden = diagnostics.length === 0;
  const missingCount = diagnostics.reduce((count, item) => count + item.missingFields.length, 0);
  document.getElementById("diagnostics-summary").textContent = `${diagnostics.length.toLocaleString()} device records have ${missingCount.toLocaleString()} missing attribute(s).`;
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadDiagnostics(format) {
  const diagnostics = window.dashboardInventoryDiagnostics || [];
  if (!diagnostics.length) return;
  const content = format === "json"
    ? JSON.stringify(diagnostics, null, 2)
    : [
        ["Device ID", "Device Name", "Missing Attributes"].map(csvCell).join(","),
        ...diagnostics.map((item) => [
          item.deviceId,
          item.deviceName,
          item.missingFields.join("; ")
        ].map(csvCell).join(","))
      ].join("\r\n");
  const blob = new Blob([content], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `soti-missing-inventory-attributes.${format}`;
  link.click();
  URL.revokeObjectURL(url);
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

document.querySelectorAll("[data-model-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    modelFilters.mode = button.dataset.modelFilter;
    document.querySelectorAll("[data-model-filter]").forEach((filterButton) => {
      const selected = filterButton === button;
      filterButton.classList.toggle("is-selected", selected);
      filterButton.setAttribute("aria-pressed", String(selected));
    });
    refreshModelExplorer();
  });
});
document.getElementById("model-search").addEventListener("input", (event) => {
  modelFilters.search = event.target.value;
  refreshModelExplorer();
});
document.getElementById("clear-model-filters").addEventListener("click", () => {
  modelFilters.osVersion = null;
  modelFilters.manufacturer = null;
  modelFilters.mode = "all";
  modelFilters.search = "";
  document.getElementById("model-search").value = "";
  document.querySelector('[data-model-filter="all"]').click();
  refreshModelExplorer();
});
document.getElementById("download-diagnostics-csv").addEventListener("click", () => downloadDiagnostics("csv"));
document.getElementById("download-diagnostics-json").addEventListener("click", () => downloadDiagnostics("json"));

loadStatus();
window.setInterval(loadStatus, REFRESH_INTERVAL_MS);
