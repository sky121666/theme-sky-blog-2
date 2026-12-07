import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  utimesSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export const PACKAGE_EXCLUDE_ENTRIES = [
  ".git/*",
  ".github/*",
  ".playwright-mcp/*",
  "build.gradle",
  "eslint.config.mjs",
  "gradle/*",
  "gradlew",
  "gradlew.bat",
  "node_modules/*",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "src/*",
  "scripts/*",
  "settings.gradle",
  "tailwind.config.js",
  "tsconfig.json",
  "vite.config.ts",
];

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
  "templates/assets/main.iife.js",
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

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const RELEASE_PATH_PATTERN = /^dist\/[A-Za-z0-9][A-Za-z0-9._+-]*\.zip$/;
const FIXED_ARCHIVE_TIME = new Date("2000-01-01T00:00:00.000Z");

const isAllowedRootEntry = (e) =>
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
  if (!Number.isSafeInteger(packageBytes) || packageBytes <= 0)
    errors.push("Compressed theme package size is missing or invalid");
  if (errors.length === 0) {
    const fontBytes = REQUIRED_FIGLET_FONTS.reduce((sum, f) => sum + assetSizes[`templates/assets/fonts/${f}.flf`], 0);
    console.info(
      `Package bytes: css=${assetSizes["templates/assets/main.css"]}, js=${assetSizes["templates/assets/main.iife.js"]}, icon=${assetSizes["templates/assets/images/theme-icon.png"]}, figlet=${fontBytes}, zip=${packageBytes}`,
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

function collectArchiveNodes(rootDir, dir = rootDir) {
  const directories = [];
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    const rel = relative(rootDir, abs).split("\\").join("/");
    const stat = lstatSync(abs);
    if (stat.isDirectory()) {
      directories.push({ abs, rel });
      const nested = collectArchiveNodes(rootDir, abs);
      directories.push(...nested.directories);
      files.push(...nested.files);
    } else if (stat.isFile()) {
      files.push({ abs, rel });
    } else {
      throw new Error(`Unsupported non-file package entry: ${rel}`);
    }
  }
  return { directories, files };
}

export function rewriteZipDeterministically(archivePath) {
  const absArchive = resolve(archivePath);
  if (!existsSync(absArchive)) throw new Error(`Theme package not found: ${archivePath}`);
  const tmp = mkdtempSync(join(dirname(absArchive), ".theme-package-normalize-"));
  const extracted = join(tmp, "contents");
  const normalized = join(tmp, "normalized.zip");
  try {
    mkdirSync(extracted);
    execFileSync("unzip", ["-qq", absArchive, "-d", extracted], { stdio: "pipe" });
    const { directories, files } = collectArchiveNodes(extracted);
    files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    for (const d of directories) {
      chmodSync(d.abs, 0o755);
      utimesSync(d.abs, FIXED_ARCHIVE_TIME, FIXED_ARCHIVE_TIME);
    }
    for (const f of files) {
      chmodSync(f.abs, 0o644);
      utimesSync(f.abs, FIXED_ARCHIVE_TIME, FIXED_ARCHIVE_TIME);
    }
    execFileSync("zip", ["-X", "-q", "-9", normalized, ...files.map((f) => f.rel)], {
      cwd: extracted,
      env: { ...process.env, TZ: "UTC" },
      stdio: "pipe",
    });
    renameSync(normalized, absArchive);
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
}
