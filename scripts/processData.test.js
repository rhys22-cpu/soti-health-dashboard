import test from "node:test";
import assert from "node:assert/strict";
import {
  filterRelevantActiveThreats,
  isVersionRelevant,
  MOBICONTROL_SERVER_VERSION,
  processData
} from "./processData.js";

const config = {
  thresholds: { nearEolDays: 180, criticalDays: 90 },
  osLifecycleProducts: { android: "android" }
};

function oneDevice(endDate) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + endDate);
  return {
    devices: [{ platform: "Android", osVersion: "14", manufacturer: "Example", model: "Phone" }],
    advisories: [],
    productLifecycle: [],
    osLifecycle: { android: [{ cycle: "14", eol: date.toISOString().slice(0, 10) }] },
    config,
    mobiControlVersion: null
  };
}

test("classifies OS support at the critical and near-EOL boundaries", () => {
  assert.equal(processData(oneDevice(89)).deviceOsLifecycle[0].statusCode, "critical");
  assert.equal(processData(oneDevice(90)).deviceOsLifecycle[0].statusCode, "near-eol");
  assert.equal(processData(oneDevice(179)).deviceOsLifecycle[0].statusCode, "near-eol");
  assert.equal(processData(oneDevice(180)).deviceOsLifecycle[0].statusCode, "supported");
});

test("marks expired support as EOL and counts every affected device", () => {
  const result = processData(oneDevice(-2));
  assert.equal(result.deviceOsLifecycle[0].statusCode, "eol");
  assert.equal(result.eolDeviceCount, 1);
  assert.equal(result.overallStatus, "red");
});

test("treats known OS lifecycle data without an end date as supported without labeling it TBC", () => {
  const result = processData({
    ...oneDevice(365),
    osLifecycle: { android: [{ cycle: "14" }] }
  });
  assert.equal(result.deviceOsLifecycle[0].status, "Supported");
  assert.equal(result.deviceOsLifecycle[0].statusCode, "supported");
  assert.equal(result.deviceOsLifecycle[0].endOfSupport, "Not announced");
  assert.equal(result.overallStatus, "green");
});

test("publishes aggregate inventory without retaining individual device records", () => {
  const result = processData({
    ...oneDevice(365),
    osLifecycle: { android: [{ cycle: "14", eol: "2099-01-01" }] }
  });

  assert.equal(result.deviceCount, 1);
  assert.deepEqual(result.deviceSummary, { "Android 14": 1 });
  assert.equal(Object.hasOwn(result, "deviceInventory"), false);
  assert.equal(Object.hasOwn(result, "deviceFieldMappings"), false);
});

test("pins the MobiControl server version and filters threats to active, relevant notices", () => {
  const advisories = [
    {
      status: "Active",
      product: "SOTI MobiControl",
      versionInformation: `Affected version ${MOBICONTROL_SERVER_VERSION}`,
      severity: "High"
    },
    {
      status: "Resolved",
      product: "SOTI MobiControl",
      versionInformation: `Affected version ${MOBICONTROL_SERVER_VERSION}`,
      severity: "Critical"
    },
    {
      status: "Active",
      product: "SOTI MobiControl",
      versionInformation: "Affected versions prior to 2025.1.5.1036",
      severity: "Critical"
    },
    {
      status: "Active",
      product: "Another product",
      versionInformation: `Affected version ${MOBICONTROL_SERVER_VERSION}`,
      severity: "Critical"
    }
  ];

  assert.equal(MOBICONTROL_SERVER_VERSION, "2025.1.5.1036");
  assert.deepEqual(filterRelevantActiveThreats(advisories), [advisories[0]]);
  assert.equal(isVersionRelevant(`Fixed in ${MOBICONTROL_SERVER_VERSION}`, MOBICONTROL_SERVER_VERSION), false);
  assert.equal(isVersionRelevant(`Versions up to ${MOBICONTROL_SERVER_VERSION}`, MOBICONTROL_SERVER_VERSION), true);
});

test("shows no matching active threats as green", () => {
  const result = processData({
    devices: [],
    advisories: [{
      status: "Resolved",
      product: "SOTI MobiControl",
      versionInformation: `Affected version ${MOBICONTROL_SERVER_VERSION}`,
      severity: "Critical"
    }],
    productLifecycle: [],
    osLifecycle: {},
    config
  });

  assert.deepEqual(result.vulnerabilities, []);
  assert.equal(result.overallStatus, "green");
});

test("sorts device OS lifecycle rows alphabetically rather than by count", () => {
  const result = processData({
    devices: [
      { platform: "Windows", osVersion: "11", manufacturer: "A", model: "A" },
      { platform: "Android", osVersion: "14", manufacturer: "B", model: "B" },
      { platform: "Android", osVersion: "14", manufacturer: "B", model: "B" }
    ],
    advisories: [],
    productLifecycle: [],
    osLifecycle: {},
    config: { ...config, osLifecycleProducts: {} }
  });

  assert.deepEqual(result.deviceOsLifecycle.map((item) => item.osVersion), ["Android 14", "Windows 11"]);
});

test("shows only Android versions already EOL or due within 365 days in platform support", () => {
  const endDate = (days) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const result = processData({
    devices: [
      { platform: "Android", osVersion: "13", manufacturer: "A", model: "A" },
      { platform: "Android", osVersion: "14", manufacturer: "B", model: "B" },
      { platform: "Android", osVersion: "15", manufacturer: "C", model: "C" },
      { platform: "Windows", osVersion: "10", manufacturer: "D", model: "D" }
    ],
    advisories: [],
    productLifecycle: [],
    osLifecycle: {
      android: [
        { cycle: "13", eol: endDate(-10) },
        { cycle: "14", eol: endDate(365) },
        { cycle: "15", eol: endDate(366) }
      ],
      windows: [{ cycle: "10", eol: endDate(30) }]
    },
    config: {
      ...config,
      osLifecycleProducts: { android: "android", windows: "windows" }
    }
  });

  assert.deepEqual(result.androidPlatformSupport.map((item) => item.osVersion), ["Android 13", "Android 14"]);
});

test("normalizes AndroidPlus and keeps devices with unreported OS data in explicit totals", () => {
  const result = processData({
    devices: [
      { platform: "AndroidPlus", osVersion: "8.1.0", manufacturer: "DeviceCo", model: "Legacy" },
      { platform: "Unknown", osVersion: "14", manufacturer: "HiddenCo", model: "Hidden" },
      { platform: "Android", osVersion: "Unknown", manufacturer: "HiddenCo", model: "Unknown OS" },
      { platform: "Android", osVersion: "14", manufacturer: "", model: "" }
    ],
    advisories: [],
    productLifecycle: [],
    osLifecycle: { android: [] },
    config
  });

  assert.equal(result.deviceCount, 4);
  assert.deepEqual(result.deviceSummary, { "Android 8.1": 1, "Android 14": 1, "Unknown / Unreported": 2 });
  assert.deepEqual(result.manufacturerSummary, { Deviceco: 1, Hiddenco: 2, "Unknown / Unreported": 1 });
  assert.deepEqual(result.modelSummary, { Legacy: 1, Hidden: 1, "Unknown OS": 1, "Unknown / Unreported": 1 });
  assert.equal(result.deviceOsLifecycle.length, 3);
  const legacy = result.deviceOsLifecycle.find((item) => item.osVersion === "Android 8.1");
  assert.equal(legacy.statusCode, "eol");
  assert.equal(legacy.endOfSupport, "2021-01-10");
  assert.equal(result.deviceOsLifecycle.find((item) => item.osVersion === "Unknown / Unreported").deviceCount, 2);
  assert.equal(result.deviceOsLifecycle.find((item) => item.osVersion === "Unknown / Unreported").endOfSupport, "TBC");
  assert.deepEqual(result.androidPlatformSupport.map((item) => item.endOfSupport), ["2021-01-10"]);
  assert.equal(Object.values(result.deviceSummary).reduce((sum, count) => sum + count, 0), result.deviceCount);
  assert.equal(Object.values(result.manufacturerSummary).reduce((sum, count) => sum + count, 0), result.deviceCount);
  assert.equal(Object.values(result.modelSummary).reduce((sum, count) => sum + count, 0), result.deviceCount);
  assert.equal(result.modelBreakdown.reduce((sum, item) => sum + item.deviceCount, 0), result.deviceCount);
  assert.equal(Object.values(result.fleetLifecycleSummary).reduce((sum, count) => sum + count, 0), result.deviceCount);
});

test("maps Android 14 through 16 to active support dates without changing their supported status", () => {
  const result = processData({
    devices: ["14", "15", "16"].map((osVersion) => ({
      platform: "Android", osVersion, manufacturer: "Samsung", model: `Device ${osVersion}`
    })),
    advisories: [],
    productLifecycle: [],
    osLifecycle: { android: [] },
    config: {
      ...config,
      androidActiveVersions: ["14", "15", "16"],
      androidLifecycleOverrides: {
        "14": { endOfSupport: "Oct 2026 (OEM Extended)", status: "Active / Supported", statusCode: "supported" },
        "15": { endOfSupport: "Oct 2027", status: "Active / Supported", statusCode: "supported" },
        "16": { endOfSupport: "Oct 2028", status: "Active / Supported", statusCode: "supported" }
      }
    }
  });

  assert.deepEqual(result.deviceOsLifecycle.map(({ status, endOfSupport }) => [status, endOfSupport]), [
    ["Active / Supported", "Oct 2026 (OEM Extended)"],
    ["Active / Supported", "Oct 2027"],
    ["Active / Supported", "Oct 2028"]
  ]);
});

test("aggregates duplicate hardware models with per-OS lifecycle counts", () => {
  const result = processData({
    devices: [
      { platform: "Android", osVersion: "14", manufacturer: "Zebra Technologies", model: "TC22" },
      { platform: "Android", osVersion: "14", manufacturer: "Zebra Technologies", model: "TC22" },
      { platform: "Android", osVersion: "15", manufacturer: "Zebra Technologies", model: "TC22" },
      { platform: "Android", osVersion: "13", manufacturer: "Zebra Technologies", model: "TC22" }
    ],
    advisories: [],
    productLifecycle: [],
    osLifecycle: { android: [{ cycle: "13", eol: "2026-03-02" }] },
    config
  });
  const tc22 = result.modelBreakdown.find((item) => item.model === "TC22");

  assert.equal(result.modelBreakdown.length, 1);
  assert.equal(tc22.deviceCount, 4);
  assert.deepEqual(tc22.osBreakdown.map(({ osVersion, deviceCount, lifecycleStatusCode }) => [
    osVersion, deviceCount, lifecycleStatusCode
  ]), [
    ["Android 14", 2, "supported"],
    ["Android 15", 1, "supported"],
    ["Android 13", 1, "eol"]
  ]);
});

test("normalizes manufacturer casing and explains EOL action when no threats match", () => {
  const result = processData({
    ...oneDevice(-2),
    devices: [{ platform: "Android", osVersion: "14", manufacturer: "samsung", model: "Tablet" }],
    osLifecycle: { android: [{ cycle: "14", eol: "2020-01-01" }] }
  });

  assert.deepEqual(result.manufacturerSummary, { Samsung: 1 });
  assert.equal(result.overallSummary, "1 device is running an End-of-Life Android version.");
});
