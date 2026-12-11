import test from "node:test";
import assert from "node:assert/strict";
import { getSecurityNotifications } from "./getSecurityNotifications.js";

test("parses advisory status and affected version information", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(`
    <table>
      <tr>
        <th>CVE</th><th>Status</th><th>Severity</th><th>Product</th>
        <th>Version Information</th><th>Published Date</th>
      </tr>
      <tr>
        <td>CVE-2025-1234</td><td>Active</td><td>High</td><td>SOTI MobiControl</td>
        <td>2025.1.5.1036</td><td>2025-01-15</td>
      </tr>
    </table>`, { status: 200, headers: { "content-type": "text/html" } });

  try {
    const advisories = await getSecurityNotifications("https://example.test/advisories");
    assert.equal(advisories.length, 1);
    assert.equal(advisories[0].status, "Active");
    assert.equal(advisories[0].versionInformation, "2025.1.5.1036");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
