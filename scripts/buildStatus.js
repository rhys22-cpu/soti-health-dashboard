import { readFile, writeFile } from "node:fs/promises";
import { getSotiSettings, getAccessToken } from "./auth.js";
import { getDevices } from "./getDevices.js";
import { getProductLifecycle, getOsLifecycleData } from "./getLifecycleData.js";
import { getSecurityNotifications } from "./getSecurityNotifications.js";
import { processData } from "./processData.js";
import { fetchJson } from "./http.js";
import { findConfiguredValue } from "./fieldMappings.js";

const config = JSON.parse(await readFile(new URL("../config.json", import.meta.url), "utf8"));
const statusPath = new URL("../status.json", import.meta.url);

async function optionalMobiControlVersion(settings, token, path) {
  if (!path) return null;
  const url = new URL(`${settings.apiBaseUrl}${path}`);
  try {
    const payload = await fetchJson(url, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" }
    }, "Optional MobiControl version");
    const value = findConfiguredValue(payload, config.api.serverVersionFields);
    return value ? String(value) : null;
  } catch (error) {
    console.warn(`Optional MobiControl version lookup unavailable: ${error.message}`);
    return null;
  }
}

async function sourceResult(name, task) {
  try {
    return { value: await task(), source: { status: "ok", error: null } };
  } catch (error) {
    console.error(`${name} source failed: ${error.message}`);
    return { value: [], source: { status: "error", error: error.message } };
  }
}

async function main() {
  console.info("Starting SOTI Health Dashboard scan.");
  const settings = getSotiSettings(config);
  const token = await getAccessToken(settings);
  const inventory = await getDevices(config, settings, token);
  const { devices } = inventory;
  console.info(`Inventory complete: ${devices.length} devices.`);

  const [security, lifecycle] = await Promise.all([
    sourceResult("Security notifications", () => getSecurityNotifications(config.sources.securityNotifications)),
    sourceResult("Product lifecycle", () => getProductLifecycle(config.sources.productLifecycle))
  ]);
  const osLifecycleResult = await sourceResult(
    "Device OS lifecycle",
    () => getOsLifecycleData(config, devices)
  );
  const mobiControlVersion = await optionalMobiControlVersion(settings, token, config.api.serverInfoPath);
  const status = processData({
    devices,
    advisories: security.value,
    productLifecycle: lifecycle.value,
    osLifecycle: osLifecycleResult.value,
    config,
    mobiControlVersion
  });
  status.sources = {
    inventory: {
      status: inventory.mappingWarnings.length ? "partial" : "ok",
      error: null,
      deviceCount: devices.length,
      mappingWarnings: inventory.mappingWarnings
    },
    securityNotifications: security.source,
    productLifecycle: lifecycle.source,
    deviceOsLifecycle: osLifecycleResult.source
  };

  const errors = Object.values(status.sources).filter((source) => source.status === "error");
  if (errors.length) {
    status.overallStatus = "red";
    status.overallSummary = `${errors.length} data source(s) failed. Health assessment is incomplete; review scan coverage.`;
  }
  if (status.deviceOsLifecycle.some((item) => item.statusCode === "unknown")) {
    status.sources.deviceOsLifecycle.status = "partial";
    if (status.overallStatus === "green") status.overallStatus = "amber";
  }
  if (inventory.mappingWarnings.length && status.overallStatus === "green") {
    status.overallStatus = "amber";
  }

  await writeFile(statusPath, `${JSON.stringify(status, null, 2)}\n`);
  console.info(`Wrote status.json: ${status.overallStatus}; ${status.deviceCount} devices; ${status.vulnerabilities.length} advisories.`);
}

main().catch((error) => {
  console.error(`Scan failed: ${error.message}`);
  process.exitCode = 1;
});
