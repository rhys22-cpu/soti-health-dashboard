# SOTI Health Dashboard

A self-hosted GitHub Pages dashboard that scans a SOTI MobiControl Cloud tenant, summarizes managed device inventory, and compares available security and lifecycle information. All credentials stay in GitHub Actions secrets; the browser reads only the generated public `status.json`.

## Setup

1. Add the project files to a GitHub repository and use the `main` branch.
2. In **Settings → Secrets and variables → Actions**, add these repository secrets:

   | Secret | Value |
   | --- | --- |
   | `SOTI_URL` | Your tenant host, such as `https://tenant.mobicontrolcloud.com` |
   | `SOTI_CLIENT_ID` | MobiControl API client ID |
   | `SOTI_CLIENT_SECRET` | MobiControl API client secret |
   | `SOTI_USERNAME` | API user with read access to device inventory |
   | `SOTI_PASSWORD` | API user's password |

3. Ensure the API client and user are enabled for the MobiControl REST API and have permission to view the device groups and device data needed for inventory. The workflow uses the password grant at `/MobiControl/api/token` and reads pages from `/MobiControl/api/devices`.
4. In **Settings → Actions → General → Workflow permissions**, allow read and write permissions. The workflow also declares `contents: write` so it can commit `status.json`.
5. In **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/(root)`, then save.
6. Open **Actions → Check SOTI health → Run workflow** to perform the first scan. The scheduled scan runs daily at 4:00 AM UTC. GitHub may delay scheduled runs during high load.

The initial `status.json` is intentionally `unknown`; it becomes meaningful after a successful scan. Open the published Pages URL after the first commit completes.

## Configuration and data behavior

Edit `config.json` to adjust the MobiControl API paths, page limits, data sources, or lifecycle thresholds. The API base defaults to `/MobiControl/api`; `SOTI_URL` can be a tenant hostname or an HTTPS URL. MobiControl Server is pinned to version `2025.1.5.1036`; the scan makes no API call to discover its version.

Device properties are discovered from the inventory response and normalized through `api.deviceFieldMappings`. Each field is an ordered list of candidate API property names; matching ignores case and punctuation and searches nested objects. If SOTI changes a property name, add the new name to the corresponding list in `config.json`. The resolved property paths and any unmapped or empty fields are reported in the dashboard and `status.json`. The collection wrapper, access-token property, optional version properties, and API `acceptLanguage` are configurable under `api` as well.

Security notifications and product lifecycle information are fetched from the SOTI URLs in the config. Threat Intelligence includes only notifications explicitly marked active whose MobiControl product/version information matches the pinned server version; no matching active threats means no matching SOTI threat, while overall health still reflects lifecycle and service issues. Device OS support dates are fetched from the public, community-maintained endoflife.date API for Android, iOS/iPadOS, Windows, and macOS. Android 14-16 use configured display dates (Oct 2026 (OEM Extended), Oct 2027, and Oct 2028) and remain Active / Supported; Android security support varies by device and manufacturer, so device-specific commitments should be verified with the OEM. A known OS with no published end date displays Not announced; TBC is reserved for Unknown / Unreported OS data.

The Service Health panel reads the authenticated MobiControl API endpoint configured as `api.externalServicesStatusPath` (default `/externalServices/status`). It lists only services with broken/unhealthy states; if the request succeeds and no services are broken, it reports all services green. An unavailable or unrecognized response is shown as unverified, never as healthy. Adjust `api.externalServiceFieldMappings` if your tenant uses different response property names.

Inventory normalization treats `AndroidPlus` as Android and shortens Android `8.1.0` to `8.1`, with support ending on 2021-01-10. Missing OS, manufacturer, and model values are grouped as `Unknown / Unreported`, so every breakdown reconciles to the managed-device total. Manufacturers are normalized to title case. The lifecycle table, fleet-health chart, manufacturer split, and searchable model explorer use aggregate counts only. This project has no paid service or runtime package dependency. Modify `osLifecycleProducts` if your fleet uses other operating systems.

The scanner:

- retries transient network errors, HTTP 408/425/429, and server errors with exponential backoff;
- fails the workflow on authentication or inventory errors, preserving the last known status rather than publishing a false healthy result;
- records source parsing/fetch failures in `status.json` and marks the result red/incomplete;
- treats a missing support end date for a recognized OS as supported/Not announced, while missing OS identity remains Unknown / Unreported with a TBC end date;
- flags vendor advisories for review but does **not** claim a device is vulnerable unless its applicability can be confirmed separately;
- treats expired support as EOL, less than 90 days as critical, and less than 180 days as near-EOL.

SOTI may change its public page markup. Review the Actions log and the dashboard's scan coverage line if a source is marked as failed. The initial workflow only scrapes structured HTML tables and falls back to CVE/context extraction for security notices; verify the parsed records against the linked vendor source.

The dashboard requests `status.json` on page load and every five minutes. The scanner processes device records in memory and publishes aggregate counts, plus device IDs/names only for records missing OS version, agent version, manufacturer, or model. Those diagnostic records can be downloaded as CSV or JSON from the scan coverage section. Review repository and Pages visibility before enabling diagnostics on a public site.

## Local checks

Node.js 20 is required to run the scanner:

```sh
node scripts/buildStatus.js
```
