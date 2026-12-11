import test from "node:test";
import assert from "node:assert/strict";
import { getDevices } from "./getDevices.js";

test("discovers configured device fields from a changed, nested API response", async () => {
  const originalFetch = globalThis.fetch;
  let requestHeaders;
  globalThis.fetch = async (_url, options) => {
    requestHeaders = options.headers;
    return new Response(JSON.stringify({
    "Result Set": [{
      "Device Display Label": "Front desk tablet",
      "Device ID": "device-1",
      Runtime: {
        "Platform Type": "Android",
        "OS Version": "14"
      },
      Software: { "Agent Release": "2026.1" },
      Brand: "Example Corp",
      Hardware: { "Product Model": "Tab X" }
    }]
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const result = await getDevices({
      api: {
        pageSize: 50,
        maxDevicePages: 2,
        devicesPath: "/devices",
        acceptLanguage: "en-US",
        deviceCollectionFields: ["Result Set"],
        deviceFieldMappings: {
          deviceName: ["Device Display Label"],
          deviceId: ["Device ID"],
          platform: ["Platform Type"],
          osVersion: ["OS Version"],
          agentVersion: ["Agent Release"],
          manufacturer: ["Brand"],
          model: ["Product Model"]
        }
      }
    }, { apiBaseUrl: "https://tenant.example/MobiControl/api" }, "test-token");

    assert.deepEqual(result.devices[0], {
      deviceName: "Front desk tablet",
      deviceId: "device-1",
      platform: "Android",
      osVersion: "14",
      agentVersion: "2026.1",
      manufacturer: "Example Corp",
      model: "Tab X"
    });
    assert.deepEqual(result.fieldMappings, {
      deviceName: "Device Display Label",
      deviceId: "Device ID",
      platform: "Runtime.Platform Type",
      osVersion: "Runtime.OS Version",
      agentVersion: "Software.Agent Release",
      manufacturer: "Brand",
      model: "Hardware.Product Model"
    });
    assert.deepEqual(result.mappingWarnings, []);
    assert.equal(requestHeaders["accept-language"], "en-US");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collects only identities and missing attributes for the downloadable scan diagnostics", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{
    "Device ID": "device-42",
    DeviceName: "Warehouse tablet",
    Platform: "Android",
    OSVersion: "",
    AgentVersion: "2026.1",
    Manufacturer: "samsung",
    Model: ""
  }]), { status: 200, headers: { "content-type": "application/json" } });

  try {
    const result = await getDevices({
      api: {
        pageSize: 50,
        maxDevicePages: 2,
        devicesPath: "/devices",
        deviceCollectionFields: [],
        deviceFieldMappings: {
          deviceId: ["Device ID"],
          deviceName: ["DeviceName"],
          platform: ["Platform"],
          osVersion: ["OSVersion"],
          agentVersion: ["AgentVersion"],
          manufacturer: ["Manufacturer"],
          model: ["Model"]
        }
      }
    }, { apiBaseUrl: "https://tenant.example/MobiControl/api" }, "test-token");

    assert.deepEqual(result.diagnosticDevices, [{
      deviceId: "device-42",
      deviceName: "Warehouse tablet",
      missingFields: ["osVersion", "model"]
    }]);
    assert.equal(result.devices[0].manufacturer, "Samsung");
    assert.equal(Object.hasOwn(result.diagnosticDevices[0], "manufacturer"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reports fields that cannot be mapped instead of silently selecting a different value", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{ "Unexpected Label": "Tablet" }]), {
    status: 200,
    headers: { "content-type": "application/json" }
  });

  test("normalizes AndroidPlus and Android 8.1.0 during inventory mapping", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify([{
      "Device Display Label": "Legacy tablet",
      "Platform Type": "AndroidPlus",
      "OS Version": "8.1.0",
      "Agent Release": "1.0",
      Brand: "DeviceCo",
      "Product Model": "Legacy"
    }]), { status: 200, headers: { "content-type": "application/json" } });

    try {
      const result = await getDevices({
        api: {
          pageSize: 50,
          maxDevicePages: 2,
          devicesPath: "/devices",
          acceptLanguage: "en-US",
          deviceCollectionFields: [],
          deviceFieldMappings: {
            deviceName: ["Device Display Label"],
            platform: ["Platform Type"],
            osVersion: ["OS Version"],
            agentVersion: ["Agent Release"],
            manufacturer: ["Brand"],
            model: ["Product Model"]
          }
        }
      }, { apiBaseUrl: "https://tenant.example/MobiControl/api" }, "test-token");

      assert.equal(result.devices[0].platform, "Android");
      assert.equal(result.devices[0].osVersion, "8.1");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  try {
    const result = await getDevices({
      api: {
        pageSize: 50,
        maxDevicePages: 2,
        devicesPath: "/devices",
        deviceCollectionFields: [],
        deviceFieldMappings: { deviceName: ["DeviceName"] }
      }
    }, { apiBaseUrl: "https://tenant.example/MobiControl/api" }, "test-token");

    assert.equal(result.devices[0].deviceName, "Unknown");
    assert.equal(result.fieldMappings.deviceName, null);
    assert.ok(result.mappingWarnings.some((warning) => warning.includes("deviceName")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
