import { fetchJson } from "./http.js";
import { findConfiguredValue } from "./fieldMappings.js";

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Required GitHub secret ${name} is not configured.`);
  return value;
}

export function getSotiSettings(config) {
  const rawUrl = requiredEnv("SOTI_URL").trim();
  let url;
  try {
    url = new URL(rawUrl.includes("://") ? rawUrl : `https://${rawUrl}`);
  } catch {
    throw new Error("SOTI_URL must be a valid hostname or HTTPS URL.");
  }
  if (url.protocol !== "https:") throw new Error("SOTI_URL must use HTTPS.");
  if (url.username || url.password) throw new Error("Do not include credentials in SOTI_URL.");

  const basePath = config.api.basePath.replace(/\/+$/, "");
  const mountPath = basePath.replace(/\/api\/?$/i, "").replace(/\/+$/, "");
  let rootPath = url.pathname.replace(/\/+$/, "");
  if (rootPath.endsWith(basePath)) {
    rootPath = rootPath.slice(0, -basePath.length);
  } else if (mountPath && rootPath.endsWith(mountPath)) {
    rootPath = rootPath.slice(0, -mountPath.length);
  }
  const root = `${url.origin}${rootPath}`;
  const apiBaseUrl = `${root}${basePath}`;
  const tokenPath = config.api.tokenPath;
  const tokenUrl = tokenPath.startsWith(basePath)
    ? new URL(tokenPath.slice(basePath.length).replace(/^\/+/, ""), `${apiBaseUrl}/`).toString()
    : new URL(tokenPath, `${root}/`).toString();
  return {
    apiBaseUrl,
    tokenUrl,
    accessTokenField: config.api.accessTokenField,
    clientId: requiredEnv("SOTI_CLIENT_ID"),
    clientSecret: requiredEnv("SOTI_CLIENT_SECRET"),
    username: requiredEnv("SOTI_USERNAME"),
    password: requiredEnv("SOTI_PASSWORD")
  };
}

export async function getAccessToken(settings) {
  const credentials = Buffer.from(`${settings.clientId}:${settings.clientSecret}`).toString("base64");
  const body = new URLSearchParams({
    grant_type: "password",
    username: settings.username,
    password: settings.password
  });
  const payload = await fetchJson(settings.tokenUrl, {
    method: "POST",
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json"
    },
    body
  }, "SOTI authentication");

  const accessToken = findConfiguredValue(payload, [settings.accessTokenField]);
  if (typeof accessToken !== "string" || !accessToken) {
    throw new Error("SOTI authentication response did not contain an access token.");
  }
  return accessToken;
}
