import { fetchWithRetry, fetchJson } from "./http.js";
import { cleanHtml, parseTables } from "./html.js";

function headerIndex(headers, expression) {
  return headers.findIndex((value) => expression.test(value.toLowerCase().replace(/[^a-z0-9]/g, "")));
}

function readCell(row, index) {
  return index >= 0 ? row[index] || "" : "";
}

export async function getProductLifecycle(url) {
  const response = await fetchWithRetry(url, {
    headers: { "user-agent": "SOTI-Health-Dashboard/1.0", accept: "text/html" }
  }, "SOTI product lifecycle");
  const html = await response.text();
  const products = [];

  for (const rows of parseTables(html)) {
    const headerRowIndex = rows.findIndex((row) => row.some((cell) => /product|version/i.test(cell))
      && row.some((cell) => /support|end/i.test(cell)));
    if (headerRowIndex < 0) continue;
    const headers = rows[headerRowIndex];
    const productIndex = headerIndex(headers, /product|name/);
    const versionIndex = headerIndex(headers, /version|release/);
    const mainstreamIndex = headerIndex(headers, /mainstream|mainstreamsupport/);
    const supportIndex = headerIndex(headers, /endofsupport|supportend|eos|endoflife/);

    for (const row of rows.slice(headerRowIndex + 1)) {
      const cells = row.join(" ");
      if (!/mobicontrol/i.test(cells)) continue;
      products.push({
        productName: readCell(row, productIndex) || "SOTI MobiControl",
        version: readCell(row, versionIndex) || "Not specified",
        endOfMainstreamSupport: readCell(row, mainstreamIndex),
        endOfSupport: readCell(row, supportIndex)
      });
    }
  }

  if (!products.length) {
    const text = cleanHtml(html);
    const versionPattern = /(?:MobiControl\s*)?([0-9]+(?:\.[0-9]+){1,3})/gi;
    for (const match of text.matchAll(versionPattern)) {
      const start = Math.max(0, match.index - 100);
      const context = text.slice(start, Math.min(text.length, match.index + 280));
      if (!/support|end of/i.test(context)) continue;
      products.push({
        productName: "SOTI MobiControl",
        version: match[1],
        endOfMainstreamSupport: context.match(/(?:mainstream(?:\s+support)?(?:\s+ends?)?)[^\d]*(\w+\s+\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1] || "",
        endOfSupport: context.match(/(?:end\s+of\s+support|support\s+ends?)[^\d]*(\w+\s+\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1] || ""
      });
    }
  }
  if (!products.length) throw new Error("No MobiControl lifecycle rows were recognized on the SOTI page.");
  console.info(`Parsed ${products.length} MobiControl lifecycle row(s).`);
  return products;
}

export async function getOsLifecycleData(config, devices) {
  const platformProducts = config.osLifecycleProducts || {};
  const products = [...new Set(devices.map((device) => {
    const platform = String(device.platform).toLowerCase().replace(/[^a-z]/g, "");
    return platformProducts[platform] || Object.entries(platformProducts)
      .find(([key]) => platform.includes(key))?.[1] || null;
  }).filter(Boolean))];
  const data = {};
  for (const product of products) {
    const endpoint = `${config.sources.osLifecycleApi.replace(/\/+$/, "")}/${encodeURIComponent(product)}.json`;
    data[product] = await fetchJson(endpoint, { headers: { accept: "application/json" } }, `${product} OS lifecycle data`);
    if (!Array.isArray(data[product])) throw new Error(`${product} OS lifecycle response was not a list.`);
  }
  return data;
}
