import { fetchJson } from "./http.js";

function normalizeKey(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function findField(record, candidates) {
  const keys = new Set((candidates || []).map(normalizeKey));
  const pending = [record];
  while (pending.length) {
    const current = pending.shift();
    if (!isRecord(current)) continue;
    for (const [key, value] of Object.entries(current)) {
      if (keys.has(normalizeKey(key)) && value !== undefined && value !== null && value !== "") {
        return { key, value };
      }
      if (isRecord(value)) pending.push(value);
    }
  }
  return null;
}

function collectServiceRecords(payload, mappings) {
  const records = [];
  const pending = Array.isArray(payload) ? [...payload] : [payload];
  while (pending.length) {
    const current = pending.shift();
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }
    if (!isRecord(current)) continue;

    const name = findField(current, mappings.name);
    const status = findField(current, mappings.status);
    const isBroken = findField(current, mappings.isBroken);
    const isHealthy = findField(current, mappings.isHealthy);
    if (name && (status || isBroken || isHealthy)) {
      records.push({ current, name: name.value, status, isBroken, isHealthy });
      continue;
    }
    pending.push(...Object.values(current).filter((value) => isRecord(value) || Array.isArray(value)));
  }
  return records;
}

function normalizeService(record, mappings) {
  let status = record.status?.value;
  if (typeof status === "object") {
    status = findField(status, mappings.status)?.value;
  }
  if (typeof status === "boolean") status = status ? "Healthy" : "Broken";

  if (status === undefined && typeof record.isBroken?.value === "boolean") {
    status = record.isBroken.value ? "Broken" : "Healthy";
  }
  if (status === undefined && typeof record.isHealthy?.value === "boolean") {
    status = record.isHealthy.value ? "Healthy" : "Broken";
  }
  if (status === undefined && /isbroken/i.test(record.isBroken?.key || "")) {
    status = record.isBroken.value ? "Broken" : "Healthy";
  }
  if (status === undefined && /ishealthy|isavailable/i.test(record.isHealthy?.key || "")) {
    status = record.isHealthy.value ? "Healthy" : "Broken";
  }

  const statusText = String(status ?? "").trim();
  if (!statusText) throw new Error("External service status record is missing its status.");
  const detail = findField(record.current, mappings.details)?.value;
  return {
    name: String(record.name),
    status: statusText,
    isBroken: /broken|down|unavailable|failed|failure|unhealthy|error|offline|degraded|disrupted|critical/i.test(statusText),
    details: detail === undefined ? "" : String(detail)
  };
}

export async function getExternalServicesStatus(config, settings, token) {
  const path = String(config.api.externalServicesStatusPath || "/externalServices/status").replace(/^\/+/, "");
  const url = new URL(path, `${settings.apiBaseUrl.replace(/\/+$/, "")}/`);
  const payload = await fetchJson(url, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json",
      "accept-language": config.api.acceptLanguage || "en-US"
    }
  }, "SOTI external services status");

  const mappings = config.api.externalServiceFieldMappings || {};
  const services = collectServiceRecords(payload, mappings).map((record) => normalizeService(record, mappings));
  if (!services.length) {
    throw new Error("External services status response did not contain recognizable service records.");
  }
  console.info(`Retrieved status for ${services.length} external service(s).`);
  return services;
}
