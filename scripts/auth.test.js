import test from "node:test";
import assert from "node:assert/strict";
import { getSotiSettings } from "./auth.js";

const config = {
  api: {
    basePath: "/MobiControl/api",
    tokenPath: "/MobiControl/api/token"
  }
};

test("builds the same API URLs from host, console-root, and API-root SOTI URLs", () => {
  const originalEnv = Object.fromEntries(
    ["SOTI_URL", "SOTI_CLIENT_ID", "SOTI_CLIENT_SECRET", "SOTI_USERNAME", "SOTI_PASSWORD"]
      .map((key) => [key, process.env[key]])
  );
  Object.assign(process.env, {
    SOTI_CLIENT_ID: "client",
    SOTI_CLIENT_SECRET: "secret",
    SOTI_USERNAME: "user",
    SOTI_PASSWORD: "password"
  });

  try {
    const urls = [
      "https://tenant.example",
      "https://tenant.example/MobiControl",
      "https://tenant.example/MobiControl/api"
    ].map((value) => {
      process.env.SOTI_URL = value;
      const settings = getSotiSettings(config);
      return [settings.apiBaseUrl, settings.tokenUrl];
    });

    assert.deepEqual(urls, [
      ["https://tenant.example/MobiControl/api", "https://tenant.example/MobiControl/api/token"],
      ["https://tenant.example/MobiControl/api", "https://tenant.example/MobiControl/api/token"],
      ["https://tenant.example/MobiControl/api", "https://tenant.example/MobiControl/api/token"]
    ]);
  } finally {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
