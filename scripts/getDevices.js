import { fetchJson } from "./http.js";
import { displayValue, getMappedValue, resolveFieldMappings } from "./fieldMappings.js";

function readItems(payload, collectionFields) {
  if (Array.isArray(payload)) return payload;
  const keys = new Set((collectionFields || []).map((field) => String(field).toLowerCase()));
  const pending = [payload];
  while (pending.length) {
    const current = pending.shift();
    if (Array.isArray(current)) return current;
    if (!current || typeof current !== "object") continue;
    for (const [key, value] of Object.entries(current)) {
      if (keys.has(key.toLowerCase()) && Array.isArray(value)) return value;
      if (value && typeof value === "object") pending.push(value);
    }
  }
  throw new Error("Device inventory response did not contain a configured collection field.");
}

function isUnreported(value) {
  return /^(unknown|unknown \/ unreported|n\/a|not available|not reported|none)$/i.test(String(value || "").trim());
}

function normalizeDevice(record, mappings, resolvedMappings) {
  const value = (field) => displayValue(getMappedValue(record, mappings[field], resolvedMappings[field]));
  const normalizeManufacturer = (manufacturer) => manufacturer
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s'’.-])\p{L}/gu, (letter) => letter.toUpperCase());
  const rawPlatform = value("platform");
  const platform = rawPlatform.replace(/[^a-z0-9]/gi, "").toLowerCase() === "androidplus"
    ? "Android"
    : rawPlatform;
  const rawOsVersion = value("osVersion");
  const osVersion = platform === "Android" && /^8\.1\.0$/i.test(rawOsVersion) ? "8.1" : rawOsVersion;
  return {
    deviceName: value("deviceName"),
    deviceId: value("deviceId"),
    platform,
    osVersion,
    agentVersion: value("agentVersion"),
    manufacturer: isUnreported(value("manufacturer"))
      ? "Unknown / Unreported"
      : normalizeManufacturer(value("manufacturer")),
    model: value("model")
  };
}

export async function getDevices(config, settings, token) {
  const pageSize = Number(config.api.pageSize) || 500;
  const maxPages = Number(config.api.maxDevicePages) || 200;
  const records = [];

  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(`${settings.apiBaseUrl}${config.api.devicesPath}`);
    url.searchParams.set("skip", String(page * pageSize));
    url.searchParams.set("take", String(pageSize));
    const payload = await fetchJson(url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "accept-language": config.api.acceptLanguage || "en-US"
      }
    }, `SOTI device inventory page ${page + 1}`);
    const entries = readItems(payload, config.api.deviceCollectionFields);
    records.push(...entries);
    console.info(`Retrieved SOTI inventory page ${page + 1}: ${entries.length} devices.`);
    if (entries.length < pageSize) {
      const mappings = config.api.deviceFieldMappings || {};
      const resolvedMappings = resolveFieldMappings(records, mappings);
      const devices = records.map((record) => normalizeDevice(record, mappings, resolvedMappings));
      const missingAttributes = ["osVersion", "agentVersion", "manufacturer", "model"];
      const diagnosticDevices = devices.flatMap((device) => {
        const missingFields = missingAttributes.filter((field) => isUnreported(device[field]));
        if (!missingFields.length) return [];
        return [{
          deviceId: isUnreported(device.deviceId) ? "" : device.deviceId,
          deviceName: isUnreported(device.deviceName) ? "" : device.deviceName,
          missingFields
        }];
      });
      const mappingWarnings = Object.entries(resolvedMappings)
        .filter(([field, path]) => field !== "deviceId" && !path)
        .map(([field]) => `No configured API field matched ${field}.`);
      for (const [field, path] of Object.entries(resolvedMappings)) {
        const missingCount = devices.filter((device) => isUnreported(device[field])).length;
        if (path && missingCount) {
          mappingWarnings.push(`${missingCount} device(s) have no value for ${field} (matched ${path}).`);
        }
      }
      console.info(`Resolved device API fields: ${JSON.stringify(resolvedMappings)}.`);
      if (mappingWarnings.length) console.warn(`Device field mapping warnings: ${mappingWarnings.join(" ")}`);
      return { devices, fieldMappings: resolvedMappings, mappingWarnings, diagnosticDevices };
    }
  }

  throw new Error(`SOTI device inventory exceeded ${maxPages} pages; refusing to publish an incomplete scan.`);
}
