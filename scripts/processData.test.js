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

test("treats OS lifecycle data without an end-of-support date as supported and TBC", () => {
  const result = processData({
    ...oneDevice(365),
    osLifecycle: { android: [{ cycle: "14" }] }
  });
  assert.equal(result.deviceOsLifecycle[0].status, "Supported");
  assert.equal(result.deviceOsLifecycle[0].statusCode, "supported");
  assert.equal(result.deviceOsLifecycle[0].endOfSupport, "TBC");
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

test("normalizes AndroidPlus 8.1.0 to Android 8.1 EOL and omits unknown OS devices", () => {
  const result = processData({
    devices: [
      { platform: "AndroidPlus", osVersion: "8.1.0", manufacturer: "DeviceCo", model: "Legacy" },
      { platform: "Unknown", osVersion: "14", manufacturer: "HiddenCo", model: "Hidden" },
      { platform: "Android", osVersion: "Unknown", manufacturer: "HiddenCo", model: "Unknown OS" }
    ],
    advisories: [],
    productLifecycle: [],
    osLifecycle: { android: [] },
    config
  });

  assert.equal(result.deviceCount, 3);
  assert.deepEqual(result.deviceSummary, { "Android 8.1": 1 });
  assert.deepEqual(result.manufacturerSummary, { DeviceCo: 1 });
  assert.equal(result.deviceOsLifecycle.length, 1);
  assert.equal(result.deviceOsLifecycle[0].osVersion, "Android 8.1");
  assert.equal(result.deviceOsLifecycle[0].statusCode, "eol");
  assert.equal(result.deviceOsLifecycle[0].endOfSupport, "2021-01-10");
  assert.deepEqual(result.androidPlatformSupport.map((item) => item.endOfSupport), ["2021-01-10"]);
});
