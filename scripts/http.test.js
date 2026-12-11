import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithRetry } from "./http.js";

test("adds bounded, redacted API error messages to failed requests", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    message: "Invalid request to https://tenant.example/private?token=secret"
  }), { status: 400, statusText: "Bad Request" });

  try {
    await assert.rejects(
      fetchWithRetry("https://tenant.example/MobiControl/api/devices", {}, "SOTI inventory"),
      (error) => {
        assert.match(error.message, /HTTP 400 Bad Request/);
        assert.match(error.message, /Invalid request to \[URL\]/);
        assert.doesNotMatch(error.message, /tenant\.example|secret/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
