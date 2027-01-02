import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

export const PACKAGE_FORBIDDEN_PATTERNS = [
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^package\.json$/,
  /^scripts\//,
  /^node_modules\//,
  /^\.git\//,
  /^build\.gradle$/,
  /^settings\.gradle$/,
  /^gradlew(?:\.bat)?$/,
  /^gradle\//,
  /^\.playwright-mcp\//,
  /^src\//,
  /^\.github\//,
  /^eslint\.config/,
  /^vite\.config/,
  /^tailwind\.config/,
  /^tsconfig\.json$/,
];

export const REQUIRED_FIGLET_FONTS = JSON.parse(readFileSync(new URL("../figlet-fonts.json", import.meta.url), "utf8"));
export const REQUIRED_PACKAGE_FILES = [
  "LICENSE",
  "settings.yaml",
  "theme.yaml",
  "templates/archives.html",
  "templates/assets/images/theme-icon.png",
  "templates/assets/main.css",
  "templates/assets/main.js",
  "templates/author.html",
  "templates/categories.html",
  "templates/category.html",
  "templates/error/error.html",
  "templates/index.html",
  "templates/modules/file-list.html",
  "templates/modules/runtime-assets.html",
  "templates/page.html",
  "templates/post.html",
  "templates/tag.html",
  "templates/tags.html",
  ...REQUIRED_FIGLET_FONTS.map((f) => `templates/assets/fonts/${f}.flf`),
];

const FIGLET_CHUNK_PATTERN = /^templates\/assets\/figlet-[^/]+\.js$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const RELEASE_PATH_PATTERN = /^dist\/[A-Za-z0-9][A-Za-z0-9._+-]*\.zip$/;
export const FIXED_ARCHIVE_TIME = new Date("2000-01-01T00:00:00.000Z");

export const isAllowedRootEntry = (e) =>
  e === "LICENSE" ||
  e === "README.md" ||
  /^[^/]+\.ya?ml$/.test(e) ||
  e === "templates/" ||
  e.startsWith("templates/") ||
  e === "i18n/" ||
  e.startsWith("i18n/");

export function validatePackageSelection({ allowHistorical = true, distPackageNames, expectedPackageName }) {
  const zips = distPackageNames.filter((n) => n.endsWith(".zip"));
  if (!allowHistorical && (zips.length !== 1 || zips[0] !== expectedPackageName)) {
    return [`Expected ${expectedPackageName} to be the only release package, found ${zips.join(", ") || "none"}`];
  }
  const matches = distPackageNames.filter((n) => n === expectedPackageName);
  return matches.length === 1 ? [] : [`Expected exactly one ${expectedPackageName} package, found ${matches.length}`];
}

export function validatePackageEntries(entries) {
  const errors = [];
  const normalized = entries.filter(Boolean);
  const seen = new Set();
  for (const entry of normalized) {
    if (seen.has(entry)) errors.push(`Duplicate package entry: ${entry}`);
    seen.add(entry);
    const segs = entry.split("/");
    if (entry.startsWith("/") || entry.includes("\\") || segs.some((s) => s === "." || s === "..")) {
      errors.push(`Unsafe package entry path: ${entry}`);
      continue;
    }
    if (!isAllowedRootEntry(entry)) errors.push(`Unexpected package root entry: ${entry}`);
    if (PACKAGE_FORBIDDEN_PATTERNS.some((p) => p.test(entry))) errors.push(`Forbidden package entry: ${entry}`);
  }
  for (const req of REQUIRED_PACKAGE_FILES) {
    if (!seen.has(req)) errors.push(`Missing required package file: ${req}`);
  }
  if (!normalized.some((e) => FIGLET_CHUNK_PATTERN.test(e))) {
    errors.push("Missing required dynamic figlet chunk in templates/assets/figlet-*.js");
  }
  if (!normalized.some((e) => e.startsWith("templates/") && e.endsWith(".html"))) {
    errors.push("Package must contain at least one template HTML file");
  }
  return errors;
}

export function validatePackageMetadata({
  assetSizes,
  expectedName,
  expectedPackageName,
  expectedVersion,
  figletChunkBytes,
  packageFileName,
  packageBytes,
  packageManifest,
  packagedTheme,
}) {
  const errors = [];
  if (packageFileName !== expectedPackageName)
    errors.push(`Package filename ${packageFileName} does not match ${expectedPackageName}`);
  if (packageManifest.name !== expectedName)
    errors.push(`package.json name ${packageManifest.name || "missing"} does not match ${expectedName}`);
  if (packageManifest.version !== expectedVersion)
    errors.push(`package.json version ${packageManifest.version || "missing"} does not match ${expectedVersion}`);
  if (packagedTheme.name !== expectedName)
    errors.push(`Packaged theme name ${packagedTheme.name || "missing"} does not match ${expectedName}`);
  if (packagedTheme.version !== expectedVersion)
    errors.push(`Packaged theme version ${packagedTheme.version || "missing"} does not match ${expectedVersion}`);
  for (const asset of REQUIRED_PACKAGE_FILES.filter((e) => e.startsWith("templates/assets/"))) {
    if (!Number.isSafeInteger(assetSizes[asset]) || assetSizes[asset] <= 0)
      errors.push(`Required package asset is empty: ${asset}`);
  }
  if (!Number.isSafeInteger(figletChunkBytes) || figletChunkBytes <= 0)
    errors.push("Required dynamic figlet chunk is missing or empty");
  if (!Number.isSafeInteger(packageBytes) || packageBytes <= 0)
    errors.push("Compressed theme package size is missing or invalid");
  if (errors.length === 0) {
    const fontBytes = REQUIRED_FIGLET_FONTS.reduce((sum, f) => sum + assetSizes[`templates/assets/fonts/${f}.flf`], 0);
    console.info(
      `Package bytes: css=${assetSizes["templates/assets/main.css"]}, js=${assetSizes["templates/assets/main.js"]}, figlet-chunk=${figletChunkBytes}, icon=${assetSizes["templates/assets/images/theme-icon.png"]}, figlet=${fontBytes}, zip=${packageBytes}`,
    );
  }
  return errors;
}

function validateIntegrityIdentity({ packagePath, sha256 }) {
  const errors = [];
  if (!SHA256_PATTERN.test(sha256 || "")) errors.push(`Invalid package SHA-256: ${sha256 || "missing"}`);
  if (!RELEASE_PATH_PATTERN.test(packagePath || ""))
    errors.push(`Unsafe release package path: ${packagePath || "missing"}`);
  return errors;
}

export function createPackageIntegrityRecord({ packagePath, sha256 }) {
  const errors = validateIntegrityIdentity({ packagePath, sha256 });
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return `${sha256}  ${packagePath}\n`;
}

export function validatePackageIntegrityRecord({ expectedPackagePath, expectedSha256, integrityRecord }) {
  const errors = validateIntegrityIdentity({ packagePath: expectedPackagePath, sha256: expectedSha256 });
  const norm = String(integrityRecord || "").replace(/\r\n/g, "\n");
  const lines = (norm.endsWith("\n") ? norm.slice(0, -1) : norm).split("\n");
  if (lines.length !== 1)
    return [...errors, `Integrity manifest must contain exactly one record, found ${lines.length}`];
  const m = lines[0].match(/^([0-9a-f]{64}) {2}(.+)$/);
  if (!m) return [...errors, "Integrity manifest record must use lowercase SHA-256 and a safe relative package path"];
  errors.push(...validateIntegrityIdentity({ packagePath: m[2], sha256: m[1] }));
  if (m[1] !== expectedSha256) errors.push(`Integrity manifest SHA-256 ${m[1]} does not match ${expectedSha256}`);
  if (m[2] !== expectedPackagePath)
    errors.push(`Integrity manifest path ${m[2]} does not match ${expectedPackagePath}`);
  return errors;
}

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LOCAL_SIG = 0x04034b50;

export function parseZipCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === ZIP_EOCD_SIG) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid ZIP archive: End of Central Directory record not found");
  }

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== ZIP_CD_SIG) {
      throw new Error(`Invalid ZIP Central Directory header at offset ${cursor}`);
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    entries.push({ compressedSize, compressionMethod, localHeaderOffset, name, uncompressedSize });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function readZipEntryText(buffer, entry) {
  const local = entry.localHeaderOffset;
  if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== ZIP_LOCAL_SIG) {
    throw new Error(`Invalid ZIP local file header for ${entry.name}`);
  }
  const nameLength = buffer.readUInt16LE(local + 26);
  const extraLength = buffer.readUInt16LE(local + 28);
  const dataStart = local + 30 + nameLength + extraLength;
  const payload = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.compressionMethod === 0) return payload.toString("utf8");
  if (entry.compressionMethod === 8) return inflateRawSync(payload).toString("utf8");
  throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.name}`);
}
