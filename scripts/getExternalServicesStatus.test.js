import test from "node:test";
import assert from "node:assert/strict";
import { getExternalServicesStatus } from "./getExternalServicesStatus.js";

const config = {
  api: {
    externalServicesStatusPath: "/externalServices/status",
    acceptLanguage: "en-US",
    externalServiceFieldMappings: {
      name: ["Name", "ServiceName"],
      status: ["Status", "State"],
      isBroken: ["IsBroken"],
      isHealthy: ["IsHealthy", "IsAvailable"],
      details: ["Message", "Description"]
    }
  }
};

test("reads external service status and returns broken services only for display filtering", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    assert.equal(options.headers.authorization, "Bearer test-token");
    return new Response(JSON.stringify({
      ExternalServices: [
        { ServiceName: "Enrollment", State: "Healthy" },
        { Name: "Gateway", Status: "Broken", Message: "Connection unavailable" },
        { Name: "Reports", IsAvailable: true }
      ]
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const services = await getExternalServicesStatus(
      config,
      { apiBaseUrl: "https://tenant.example/MobiControl/api" },
      "test-token"
    );
    assert.equal(requestUrl, "https://tenant.example/MobiControl/api/externalServices/status");
    assert.equal(services.length, 3);
    assert.deepEqual(services.filter((service) => service.isBroken).map((service) => service.name), ["Gateway"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unrecognized service payloads instead of reporting healthy", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ result: "ok" }), { status: 200 });
  try {
    await assert.rejects(
      getExternalServicesStatus(config, { apiBaseUrl: "https://tenant.example/MobiControl/api" }, "test-token"),
      /did not contain recognizable service records/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
