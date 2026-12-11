import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const API_BASE_URL = "https://api.github.com";
const BRANCH = "main";

export async function publishStatus({
  repository,
  token,
  statusContent,
  fetchImpl = fetch
}) {
  if (!repository || !token) {
    throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required to publish status.json.");
  }

  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28"
  };
  const fileUrl = `${API_BASE_URL}/repos/${repository}/contents/status.json`;
  const currentResponse = await fetchImpl(`${fileUrl}?ref=${BRANCH}`, { headers });
  if (!currentResponse.ok) {
    throw new Error(`GitHub status lookup failed with HTTP ${currentResponse.status}.`);
  }
  const currentFile = await currentResponse.json();
  if (typeof currentFile.sha !== "string" || !currentFile.sha) {
    throw new Error("GitHub status lookup did not return the current file SHA.");
  }

  const updateResponse = await fetchImpl(fileUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: "Update SOTI health status",
      content: Buffer.from(statusContent).toString("base64"),
      sha: currentFile.sha,
      branch: BRANCH
    })
  });
  if (!updateResponse.ok) {
    throw new Error(`GitHub status update failed with HTTP ${updateResponse.status}.`);
  }
  const result = await updateResponse.json();
  console.info(`Updated status.json in commit ${result.commit.sha}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const statusPath = new URL("../status.json", import.meta.url);
    const statusContent = await readFile(statusPath);
    await publishStatus({
      repository: process.env.GITHUB_REPOSITORY,
      token: process.env.GH_TOKEN,
      statusContent
    });
  } catch (error) {
    console.error(`Status publication failed: ${error.message}`);
    process.exitCode = 1;
  }
}
