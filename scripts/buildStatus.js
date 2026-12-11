import { readFile, writeFile } from "node:fs/promises";
import { getSotiSettings, getAccessToken } from "./auth.js";
import { getDevices } from "./getDevices.js";
import { getProductLifecycle, getOsLifecycleData } from "./getLifecycleData.js";
import { getSecurityNotifications } from "./getSecurityNotifications.js";
import { getExternalServicesStatus } from "./getExternalServicesStatus.js";
import { processData } from "./processData.js";

const config = JSON.parse(await readFile(new URL("../config.json", import.meta.url), "utf8"));
const statusPath = new URL("../status.json", import.meta.url);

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

  const [security, lifecycle, externalServices] = await Promise.all([
    sourceResult("Security notifications", () => getSecurityNotifications(config.sources.securityNotifications)),
    sourceResult("Product lifecycle", () => getProductLifecycle(config.sources.productLifecycle)),
    sourceResult("External services", () => getExternalServicesStatus(config, settings, token))
  ]);
  const osLifecycleResult = await sourceResult(
    "Device OS lifecycle",
    () => getOsLifecycleData(config, devices)
  );
  const status = processData({
    devices,
    advisories: security.value,
    productLifecycle: lifecycle.value,
    osLifecycle: osLifecycleResult.value,
    config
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
    deviceOsLifecycle: osLifecycleResult.source,
    externalServices: externalServices.source
  };
  status.inventoryDiagnostics = {
    missingAttributeCounts: inventory.diagnosticDevices.reduce((counts, device) => {
      for (const field of device.missingFields) counts[field] = (counts[field] || 0) + 1;
      return counts;
    }, {}),
    devices: inventory.diagnosticDevices
  };
  const brokenServices = externalServices.value.filter((service) => service.isBroken)
    .map(({ name, status: serviceStatus, details }) => ({ name, status: serviceStatus, details }));
  status.serviceHealth = {
    status: externalServices.source.status === "ok"
      ? brokenServices.length ? "red" : "green"
      : "unknown",
    serviceCount: externalServices.value.length,
    brokenServices
  };

  const errors = Object.values(status.sources).filter((source) => source.status === "error");
  if (errors.length) {
    status.overallStatus = "red";
    status.overallSummary = `${errors.length} data source(s) failed. Health assessment is incomplete; review scan coverage.`;
  }
  if (brokenServices.length) {
    status.overallStatus = "red";
    status.overallSummary = `${brokenServices.length} external service(s) are broken.`;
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
