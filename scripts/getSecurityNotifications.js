import { fetchWithRetry } from "./http.js";
import { cleanHtml, parseTables } from "./html.js";

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findCell(cells, headers, patterns) {
  const index = headers.findIndex((header) => patterns.some((pattern) => pattern.test(normalizeHeader(header))));
  return index >= 0 ? cells[index] || "" : "";
}

export async function getSecurityNotifications(url) {
  const response = await fetchWithRetry(url, {
    headers: { "user-agent": "SOTI-Health-Dashboard/1.0", accept: "text/html" }
  }, "SOTI security notifications");
  const html = await response.text();
  const advisories = [];

  for (const rows of parseTables(html)) {
    const headerIndex = rows.findIndex((row) => row.filter((cell) =>
      /^(cve|severity|risk|product|application|version|affected|published|date|title|summary)$/i
        .test(cell.trim())
    ).length >= 2);
    if (headerIndex < 0) continue;
    const headers = rows[headerIndex];
    for (const cells of rows.slice(headerIndex + 1)) {
      const combined = cells.join(" ");
      const cve = combined.match(/CVE-\d{4}-\d{4,}/i)?.[0] || "";
      if (!cve) continue;
      advisories.push({
        cve: cve.toUpperCase(),
        title: findCell(cells, headers, [/title/, /summary/]) || cve,
        status: findCell(cells, headers, [/status/, /state/, /active/]) || "Unknown",
        severity: findCell(cells, headers, [/severity/, /risk/]) || "Unspecified",
        product: findCell(cells, headers, [/product/, /application/]) || "Not specified",
        versionInformation: findCell(cells, headers, [/version/, /affected/]) || "Not specified",
        publishedDate: findCell(cells, headers, [/published/, /date/]) || "",
        url
      });
    }
  }

  if (!advisories.length) {
    const text = cleanHtml(html);
    const cves = [...new Set(text.match(/CVE-\d{4}-\d{4,}/gi) || [])];
    for (const cve of cves) {
      const index = text.toLowerCase().indexOf(cve.toLowerCase());
      const context = text.slice(Math.max(0, index - 180), Math.min(text.length, index + 420));
      const severity = context.match(/\b(critical|high|medium|moderate|low)\b/i)?.[0] || "Unspecified";
      const status = context.match(/\b(active|inactive|resolved|closed|unresolved)\b/i)?.[0] || "Unknown";
      advisories.push({
        cve: cve.toUpperCase(),
        title: cve.toUpperCase(),
        status,
        severity,
        product: "See SOTI notification",
        versionInformation: context,
        publishedDate: "",
        url
      });
    }
  }
  console.info(`Parsed ${advisories.length} SOTI security notification(s).`);
  return advisories;
}
