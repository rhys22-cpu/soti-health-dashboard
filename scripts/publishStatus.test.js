import test from "node:test";
import assert from "node:assert/strict";
import { publishStatus } from "./publishStatus.js";

test("publishes large status content in a GitHub Contents API request body", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === "PUT") {
      return new Response(JSON.stringify({ commit: { sha: "new-commit" } }), { status: 201 });
    }
    return new Response(JSON.stringify({ sha: "existing-file-sha" }), { status: 200 });
  };
  const statusContent = JSON.stringify({ devices: "inventory".repeat(1000) });

  await publishStatus({
    repository: "owner/repository",
    token: "test-token",
    statusContent,
    fetchImpl
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://api.github.com/repos/owner/repository/contents/status.json?ref=main");
  assert.equal(calls[1].options.method, "PUT");
  const update = JSON.parse(calls[1].options.body);
  assert.equal(update.sha, "existing-file-sha");
  assert.equal(update.branch, "main");
  assert.equal(Buffer.from(update.content, "base64").toString(), statusContent);
});
