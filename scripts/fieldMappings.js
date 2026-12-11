function normalizeFieldName(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function collectFields(record, parentPath = "", depth = 0) {
  if (!isRecord(record) || depth > 8) return [];
  return Object.entries(record).flatMap(([key, value]) => {
    const path = parentPath ? `${parentPath}.${key}` : key;
    const field = { key, path, value };
    return isRecord(value)
      ? [field, ...collectFields(value, path, depth + 1)]
      : [field];
  });
}

function candidatesFor(mapping) {
  return (Array.isArray(mapping) ? mapping : [mapping])
    .filter((candidate) => typeof candidate === "string" && candidate.trim());
}

function matchingFields(record, candidate) {
  const normalized = normalizeFieldName(candidate);
  return collectFields(record).filter((field) =>
    normalizeFieldName(field.path) === normalized
    || normalizeFieldName(field.key) === normalized
  );
}

function valueForField(record, path) {
  let value = record;
  for (const segment of path.split(".")) {
    if (!isRecord(value) || !Object.hasOwn(value, segment)) return undefined;
    value = value[segment];
  }
  return value;
}

export function resolveFieldMappings(records, configuredMappings) {
  const resolved = {};
  for (const [target, mapping] of Object.entries(configuredMappings || {})) {
    const candidates = candidatesFor(mapping);
    let selected = null;
    for (const candidate of candidates) {
      const counts = new Map();
      for (const record of records) {
        for (const field of matchingFields(record, candidate)) {
          counts.set(field.path, (counts.get(field.path) || 0) + 1);
        }
      }
      const match = [...counts.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].length - right[0].length)[0];
      if (match) {
        selected = match[0];
        break;
      }
    }
    resolved[target] = selected;
  }
  return resolved;
}

export function getMappedValue(record, configuredMapping, resolvedPath) {
  if (resolvedPath) {
    const resolvedValue = valueForField(record, resolvedPath);
    if (resolvedValue !== undefined && resolvedValue !== null && resolvedValue !== "") return resolvedValue;
  }
  for (const candidate of candidatesFor(configuredMapping)) {
    const field = matchingFields(record, candidate).find((item) => item.value !== undefined && item.value !== null && item.value !== "");
    if (field) return field.value;
  }
  return undefined;
}

export function findConfiguredValue(record, candidates) {
  return getMappedValue(record, candidates, null);
}

export function displayValue(value, fallback = "Unknown") {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}
