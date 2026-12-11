const RETRYABLE_STATUS = new Set([408, 425, 429]);

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function safeErrorDetails(response) {
  let body;
  try {
    body = await response.text();
  } catch {
    return "";
  }

  let summary = "";
  try {
    const payload = JSON.parse(body);
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      const allowedKeys = new Set(["message", "error", "error_description", "title", "detail"]);
      summary = Object.entries(payload)
        .filter(([key, value]) => allowedKeys.has(key.toLowerCase()) && typeof value === "string")
        .map(([, value]) => value)
        .join("; ");
    }
  } catch {
    if (!/^[\s]*[<{]/.test(body)) summary = body;
  }

  return summary
    .replace(/https?:\/\/\S+/gi, "[URL]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

export async function fetchWithRetry(url, options = {}, label = "request") {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (attempt === maxAttempts) throw new Error(`${label} failed after ${maxAttempts} attempts: ${error.message}`);
      const wait = 500 * (2 ** (attempt - 1));
      console.warn(`${label}: network error; retry ${attempt + 1}/${maxAttempts} in ${wait}ms.`);
      await delay(wait);
      continue;
    }

    if (response.ok) return response;
    const retryable = RETRYABLE_STATUS.has(response.status) || response.status >= 500;
    if (!retryable || attempt === maxAttempts) {
      const details = await safeErrorDetails(response);
      throw new Error(
        `${label} returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`
        + (details ? ` API message: ${details}` : "")
      );
    }

    const retryAfter = Number(response.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 30_000)
      : 500 * (2 ** (attempt - 1));
    console.warn(`${label}: HTTP ${response.status}; retry ${attempt + 1}/${maxAttempts} in ${wait}ms.`);
    await delay(wait);
  }
  throw new Error(`${label} failed unexpectedly.`);
}

export async function fetchJson(url, options = {}, label = "request") {
  const response = await fetchWithRetry(url, options, label);
  try {
    return await response.json();
  } catch {
    throw new Error(`${label} returned invalid JSON.`);
  }
}
