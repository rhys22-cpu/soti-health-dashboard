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

function canonicalPlatform(value) {
  return String(value || "").replace(/[^a-z0-9]/gi, "").toLowerCase() === "androidplus"
    ? "Android"
    : String(value || "").trim();
}

function isKnownOsValue(value) {
  return Boolean(String(value || "").trim())
    && !/^(unknown|unknown \/ unreported|n\/a|not available|not reported|none)$/i.test(String(value).trim());
}

const UNKNOWN_INVENTORY_VALUE = "Unknown / Unreported";

function inventoryValue(value) {
  const normalized = String(value || "").trim().replace(/\s+/g, " ");
  return isKnownOsValue(normalized) ? normalized : UNKNOWN_INVENTORY_VALUE;
}

function normalizeManufacturer(value) {
  const normalized = inventoryValue(value);
  if (normalized === UNKNOWN_INVENTORY_VALUE) return normalized;
  return normalized.toLowerCase().replace(/(^|[\s'’.-])\p{L}/gu, (letter) => letter.toUpperCase());
}

export const MOBICONTROL_SERVER_VERSION = "2025.1.5.1036";

function isActiveThreat(advisory) {
  const status = String(advisory.status || "").trim();
  return /^(active|open|unresolved|in progress|true|yes)$/i.test(status);
}

function compareVersions(left, right) {
  const leftParts = String(left).split(".").map(Number);
  const rightParts = String(right).split(".").map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function isVersionRelevant(versionInformation, targetVersion) {
  const information = String(versionInformation || "");
  const escapedVersion = targetVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exact = new RegExp(`(?<![\\d.])${escapedVersion}(?![\\d.])`, "i");
  const exactMatch = exact.exec(information);
  if (exactMatch) {
    const before = information.slice(Math.max(0, exactMatch.index - 40), exactMatch.index);
    if (/(?:fixed|patched|resolved)\s+(?:in|with)\s*$/i.test(before)) return false;
    const boundary = before.match(/(<=|>=|<|>|prior to|before|less than|older than|earlier than|after|greater than|newer than)\s*$/i);
    if (boundary) return boundary[1] === "<=" || boundary[1] === ">=" ? true : false;
    return true;
  }

  const targetParts = targetVersion.split(".");
  const wildcard = new RegExp(
    `(?<![\\d.])${targetParts.slice(0, -1).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\.")}\\.(?:x|\\*)`,
    "i"
  );
  if (wildcard.test(information)) return true;

  const versions = [...information.matchAll(/\b\d+(?:\.\d+){1,3}\b/g)].map((match) => match[0]);
  const range = information.match(/(\d+(?:\.\d+){1,3})\s*(?:-|–|to|through)\s*(\d+(?:\.\d+){1,3})/i);
  if (range) {
    return compareVersions(targetVersion, range[1]) >= 0
      && compareVersions(targetVersion, range[2]) <= 0;
  }

  const comparator = information.match(/(<=|>=|<|>|before|prior to|earlier than|up to|through|from)\s*(\d+(?:\.\d+){1,3})/i);
  if (comparator) {
    const comparison = compareVersions(targetVersion, comparator[2]);
    if (/^(?:<|before|prior to|earlier than)$/i.test(comparator[1])) return comparison < 0;
    if (/^(?:<=|up to|through)$/i.test(comparator[1])) return comparison <= 0;
    if (/^(?:>|from)$/i.test(comparator[1])) return comparison >= 0;
    if (comparator[1] === ">=") return comparison >= 0;
    return comparison > 0;
  }

  return versions.some((version) => normalizeVersion(version) === targetVersion);
}

export function filterRelevantActiveThreats(advisories, targetVersion = MOBICONTROL_SERVER_VERSION) {
  return advisories.filter((advisory) => {
    const product = `${advisory.product || ""} ${advisory.title || ""}`;
    return isActiveThreat(advisory)
      && /mobicontrol/i.test(product)
      && isVersionRelevant(advisory.versionInformation, targetVersion);
  });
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
  config
}) {
  const now = new Date();
  const thresholds = config.thresholds;
  const normalizedDevices = devices
    .map((device) => {
      const platform = inventoryValue(canonicalPlatform(device.platform));
      const rawVersion = inventoryValue(device.osVersion);
      const osVersion = platform === "Android" && /^8\.1\.0$/i.test(rawVersion) ? "8.1" : rawVersion;
      return {
        ...device,
        platform,
        osVersion,
        manufacturer: normalizeManufacturer(device.manufacturer),
        model: inventoryValue(device.model),
        hasKnownOs: platform !== UNKNOWN_INVENTORY_VALUE && osVersion !== UNKNOWN_INVENTORY_VALUE
      };
    });
  const countBy = (values) => values.reduce((counts, value) => {
    const key = inventoryValue(value);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const deviceSummary = countBy(normalizedDevices.map((device) => device.hasKnownOs
    ? `${device.platform} ${device.osVersion}`
    : UNKNOWN_INVENTORY_VALUE));
  const manufacturerSummary = countBy(normalizedDevices.map((device) => device.manufacturer));
  const modelSummary = countBy(normalizedDevices.map((device) => device.model));

  const productRows = productLifecycle.map((product) => {
    const state = lifecycleState(product.endOfSupport, thresholds, now);
    return { ...product, ...state };
  });
  const relevantAdvisories = filterRelevantActiveThreats(advisories);

  const osCounts = new Map();
  for (const device of normalizedDevices) {
    const key = device.hasKnownOs ? `${device.platform} ${device.osVersion}` : UNKNOWN_INVENTORY_VALUE;
    const current = osCounts.get(key) || {
      osVersion: key,
      deviceCount: 0,
      product: device.hasKnownOs ? osProduct(device, config.osLifecycleProducts) : null,
      version: device.osVersion,
      hasKnownOs: device.hasKnownOs
    };
    current.deviceCount += 1;
    osCounts.set(key, current);
  }
  const deviceOsLifecycle = [...osCounts.values()].map((item) => {
    const cycles = item.product ? osLifecycle[item.product] || [] : [];
    const cycle = versionCycle(item.version, cycles);
    const androidOverride = item.product === config.osLifecycleProducts.android
      ? config.androidLifecycleOverrides?.[normalizeVersion(item.version)]
      : null;
    const isLegacyAndroid81 = item.product === config.osLifecycleProducts.android
      && normalizeVersion(item.version) === "8.1";
    const reportedEndOfSupport = isLegacyAndroid81
      ? "2021-01-10"
      : cycle && typeof cycle.eol === "string" ? cycle.eol : "";
    const hasEndOfSupport = Boolean(parseDate(reportedEndOfSupport));
    const activeAndroidVersions = (config.androidActiveVersions || []).map(normalizeVersion);
    const isActiveAndroid = item.product === config.osLifecycleProducts.android
      && activeAndroidVersions.includes(normalizeVersion(item.version))
      && !hasEndOfSupport;
    const endOfSupport = !item.hasKnownOs
      ? "TBC"
      : androidOverride?.endOfSupport || (hasEndOfSupport ? reportedEndOfSupport : "Not announced");
    const state = !item.hasKnownOs
      ? { status: "Unknown / Unreported", statusCode: "unknown", daysRemaining: null }
      : androidOverride
        ? { status: androidOverride.status, statusCode: androidOverride.statusCode, daysRemaining: null }
        : isActiveAndroid
        ? { status: "Active / Supported", statusCode: "supported", daysRemaining: null }
        : hasEndOfSupport
          ? lifecycleState(endOfSupport, thresholds, now)
          : { status: "Supported", statusCode: "supported", daysRemaining: null };
    return { ...item, endOfSupport, ...state };
  }).sort((left, right) => left.osVersion.localeCompare(right.osVersion, undefined, { numeric: true, sensitivity: "base" }));
  const lifecycleByOs = new Map(deviceOsLifecycle.map((item) => [item.osVersion, item.statusCode]));
  const modelBreakdownMap = new Map();
  for (const device of normalizedDevices) {
    const osVersion = device.hasKnownOs ? `${device.platform} ${device.osVersion}` : UNKNOWN_INVENTORY_VALUE;
    const manufacturer = device.manufacturer;
    const model = device.model;
    const key = JSON.stringify([manufacturer, model]);
    const row = modelBreakdownMap.get(key) || {
      manufacturer,
      model,
      deviceCount: 0,
      osBreakdown: new Map()
    };
    row.deviceCount += 1;
    const osRow = row.osBreakdown.get(osVersion) || {
      osVersion,
      deviceCount: 0,
      lifecycleStatusCode: lifecycleByOs.get(osVersion) || "unknown"
    };
    osRow.deviceCount += 1;
    row.osBreakdown.set(osVersion, osRow);
    modelBreakdownMap.set(key, row);
  }
  const modelBreakdown = [...modelBreakdownMap.values()]
    .map(({ osBreakdown, ...item }) => ({ ...item, osBreakdown: [...osBreakdown.values()] }));
  const eolDevices = deviceOsLifecycle
    .filter((item) => ["eol", "critical", "near-eol"].includes(item.statusCode))
    .map(({ osVersion, deviceCount, status, statusCode, endOfSupport, daysRemaining }) => ({
      osVersion, deviceCount, status, statusCode, endOfSupport, daysRemaining
    }));
  const androidPlatformSupport = deviceOsLifecycle
    .filter((item) => item.product === config.osLifecycleProducts.android
      && item.daysRemaining !== null
      && item.daysRemaining <= 365)
    .map(({ product, version, ...item }) => item);

  let overallStatus = compareAdvisories(relevantAdvisories);
  const allLifecycle = [...productRows, ...deviceOsLifecycle];
  if (allLifecycle.some((item) => item.statusCode === "eol" || item.statusCode === "critical")) overallStatus = "red";
  else if (allLifecycle.some((item) => item.statusCode === "near-eol" || item.statusCode === "unknown") && overallStatus === "green") overallStatus = "amber";
  const androidEolCount = deviceOsLifecycle
    .filter((item) => item.statusCode === "eol" && /^Android\b/i.test(item.osVersion))
    .reduce((count, item) => count + item.deviceCount, 0);
  const eolCount = deviceOsLifecycle
    .filter((item) => item.statusCode === "eol")
    .reduce((count, item) => count + item.deviceCount, 0);
  const atRiskCount = deviceOsLifecycle
    .filter((item) => ["critical", "near-eol"].includes(item.statusCode))
    .reduce((count, item) => count + item.deviceCount, 0);
  let overallSummary = relevantAdvisories.length
    ? `${relevantAdvisories.length} active threat(s) match MobiControl Server ${MOBICONTROL_SERVER_VERSION}.`
    : `No active SOTI threats match MobiControl Server ${MOBICONTROL_SERVER_VERSION}.`;
  if (!relevantAdvisories.length && androidEolCount) {
    overallSummary = androidEolCount === 1
      ? "1 device is running an End-of-Life Android version."
      : `${androidEolCount.toLocaleString()} devices are running End-of-Life Android versions.`;
  } else if (!relevantAdvisories.length && eolCount) {
    overallSummary = eolCount === 1
      ? "1 device is running an End-of-Life operating system."
      : `${eolCount.toLocaleString()} devices are running End-of-Life operating system versions.`;
  } else if (!relevantAdvisories.length && atRiskCount) {
    overallSummary = atRiskCount === 1
      ? "1 device is nearing the end of operating system support."
      : `${atRiskCount.toLocaleString()} devices are nearing end of operating system support.`;
  }

  return {
    overallStatus,
    overallSummary,
    lastChecked: now.toISOString(),
    deviceCount: devices.length,
    mobiControlVersion: MOBICONTROL_SERVER_VERSION,
    vulnerabilities: relevantAdvisories,
    productLifecycle: productRows,
    androidPlatformSupport,
    deviceSummary,
    manufacturerSummary,
    modelSummary,
    modelBreakdown,
    fleetLifecycleSummary: deviceOsLifecycle.reduce((summary, item) => {
      const key = item.statusCode === "supported"
        ? "supported"
        : item.statusCode === "eol"
          ? "eol"
          : ["critical", "near-eol"].includes(item.statusCode)
            ? "atRisk"
            : "unknown";
      summary[key] += item.deviceCount;
      return summary;
    }, { supported: 0, atRisk: 0, eol: 0, unknown: 0 }),
    deviceOsLifecycle: deviceOsLifecycle.map(({ product, version, hasKnownOs, ...item }) => item),
    eolDevices,
    eolDeviceCount: eolDevices.reduce((count, item) => count + item.deviceCount, 0),
    sources: {}
  };
}
