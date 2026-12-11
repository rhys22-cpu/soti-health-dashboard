function normalizeVersion(value) {
  return String(value || "").trim().replace(/^v/i, "").replace(/[^0-9.].*$/, "");
}

function parseDate(value) {
  if (!value || /^(unknown|n\/a|none|false|tbd)$/i.test(String(value).trim())) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function lifecycleState(endOfSupport, thresholds, now) {
  const date = parseDate(endOfSupport);
  if (!date) return { status: "Unknown", statusCode: "unknown", daysRemaining: null };
  const daysRemaining = Math.ceil((date.getTime() - now.getTime()) / 86_400_000);
  if (daysRemaining < 0) return { status: "End of Life", statusCode: "eol", daysRemaining };
  if (daysRemaining < thresholds.criticalDays) return { status: "Critical", statusCode: "critical", daysRemaining };
  if (daysRemaining < thresholds.nearEolDays) return { status: "Near End of Life", statusCode: "near-eol", daysRemaining };
  return { status: "Supported", statusCode: "supported", daysRemaining };
}

function osProduct(device, mapping) {
  const platform = String(device.platform).toLowerCase().replace(/[^a-z]/g, "");
  if (mapping[platform]) return mapping[platform];
  return Object.entries(mapping).find(([name]) => platform.includes(name))?.[1] || null;
}

function versionCycle(version, cycles) {
  const major = normalizeVersion(version).split(".")[0];
  return cycles.find((entry) => normalizeVersion(entry.cycle) === major || normalizeVersion(entry.cycle) === normalizeVersion(version));
}

function compareAdvisories(advisories) {
  let status = "green";
  if (advisories.some((item) => /critical|high/i.test(item.severity))) return "red";
  if (advisories.length) status = "amber";
  return status;
}

export function processData({
  devices,
  advisories,
  productLifecycle,
  osLifecycle,
  config,
  mobiControlVersion
}) {
  const now = new Date();
  const thresholds = config.thresholds;
  const countBy = (values) => values.reduce((counts, value) => {
    const key = value || "Unknown";
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const deviceSummary = countBy(devices.map((device) => `${device.platform} ${device.osVersion}`));
  const manufacturerSummary = countBy(devices.map((device) => device.manufacturer));
  const modelSummary = countBy(devices.map((device) => device.model));

  const productRows = productLifecycle.map((product) => {
    const state = lifecycleState(product.endOfSupport, thresholds, now);
    return { ...product, ...state };
  });
  const matchingProduct = mobiControlVersion
    ? productRows.find((product) => normalizeVersion(product.version) === normalizeVersion(mobiControlVersion))
    : null;

  const osCounts = new Map();
  for (const device of devices) {
    const key = `${device.platform} ${device.osVersion}`;
    const current = osCounts.get(key) || { osVersion: key, deviceCount: 0, product: osProduct(device, config.osLifecycleProducts), version: device.osVersion };
    current.deviceCount += 1;
    osCounts.set(key, current);
  }
  const deviceOsLifecycle = [...osCounts.values()].map((item) => {
    const cycles = item.product ? osLifecycle[item.product] || [] : [];
    const cycle = versionCycle(item.version, cycles);
    const endOfSupport = cycle && typeof cycle.eol === "string" ? cycle.eol : "";
    return { ...item, endOfSupport, ...lifecycleState(endOfSupport, thresholds, now) };
  });
  const eolDevices = deviceOsLifecycle
    .filter((item) => ["eol", "critical", "near-eol"].includes(item.statusCode))
    .map(({ osVersion, deviceCount, status, statusCode, endOfSupport, daysRemaining }) => ({
      osVersion, deviceCount, status, statusCode, endOfSupport, daysRemaining
    }));

  let overallStatus = compareAdvisories(advisories);
  const allLifecycle = [...productRows, ...deviceOsLifecycle];
  if (allLifecycle.some((item) => item.statusCode === "eol" || item.statusCode === "critical")) overallStatus = "red";
  else if (allLifecycle.some((item) => item.statusCode === "near-eol" || item.statusCode === "unknown") && overallStatus === "green") overallStatus = "amber";

  return {
    overallStatus,
    overallSummary: matchingProduct
      ? `MobiControl ${mobiControlVersion} lifecycle is ${matchingProduct.status.toLowerCase()}; advisory applicability is not confirmed by version matching.`
      : "Advisories are vendor notifications, not confirmed tenant exposure. Product version or lifecycle matching is incomplete.",
    lastChecked: now.toISOString(),
    deviceCount: devices.length,
    mobiControlVersion: mobiControlVersion || null,
    vulnerabilities: advisories,
    productLifecycle: productRows,
    deviceSummary,
    manufacturerSummary,
    modelSummary,
    deviceOsLifecycle: deviceOsLifecycle.map(({ product, version, ...item }) => item),
    eolDevices,
    eolDeviceCount: eolDevices.reduce((count, item) => count + item.deviceCount, 0),
    sources: {}
  };
}
