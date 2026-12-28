import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  utimesSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FIXED_ARCHIVE_TIME, PACKAGE_FORBIDDEN_PATTERNS, isAllowedRootEntry } from "./package-verification.mjs";
import { readThemeMetadata, readThemePackageName } from "./workflow-rules.mjs";

export function collectThemePackageFiles(rootDir, dir = rootDir) {
  const absRoot = resolve(rootDir);
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const abs = join(dir, name);
    const rel = relative(absRoot, abs).split("\\").join("/");
    const stat = lstatSync(abs);
    if (stat.isDirectory()) {
      const dirEntry = `${rel}/`;
      if (!isAllowedRootEntry(dirEntry) || PACKAGE_FORBIDDEN_PATTERNS.some((p) => p.test(dirEntry))) continue;
      files.push(...collectThemePackageFiles(absRoot, abs));
    } else if (stat.isFile()) {
      if (rel.endsWith(".map")) continue;
      if (!isAllowedRootEntry(rel) || PACKAGE_FORBIDDEN_PATTERNS.some((p) => p.test(rel))) continue;
      files.push(rel);
    } else {
      throw new Error(`Unsupported non-file package entry: ${rel}`);
    }
  }
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function buildThemePackage({ rootDir = "." } = {}) {
  const absRoot = resolve(rootDir);
  const themeYamlPath = join(absRoot, "theme.yaml");
  const { name: themeName } = readThemeMetadata(themeYamlPath);
  const packageFileName = readThemePackageName(themeYamlPath);
  const distDir = join(absRoot, "dist");
  mkdirSync(distDir, { recursive: true });

  for (const entry of readdirSync(distDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith(`${themeName}-`) && entry.name.endsWith(".zip")) {
      unlinkSync(join(distDir, entry.name));
      if (entry.name !== packageFileName) {
        console.log(`Removed stale theme package dist/${entry.name}`);
      }
    }
  }

  const files = collectThemePackageFiles(absRoot);
  if (files.length === 0) {
    throw new Error(`No packageable theme files found in ${absRoot}`);
  }

  const packagePath = join(distDir, packageFileName);
  const tmp = mkdtempSync(join(distDir, ".theme-package-stage-"));
  const staged = join(tmp, "contents");
  const stagedZip = join(tmp, packageFileName);

  try {
    mkdirSync(staged, { recursive: true });
    const directories = new Set();
    for (const rel of files) {
      const target = join(staged, rel);
      let parent = dirname(target);
      while (parent !== staged && parent.startsWith(staged)) {
        directories.add(parent);
        parent = dirname(parent);
      }
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(absRoot, rel), target);
      chmodSync(target, 0o644);
      utimesSync(target, FIXED_ARCHIVE_TIME, FIXED_ARCHIVE_TIME);
    }
    for (const dir of [...directories].sort((a, b) => b.length - a.length)) {
      chmodSync(dir, 0o755);
      utimesSync(dir, FIXED_ARCHIVE_TIME, FIXED_ARCHIVE_TIME);
    }
    execFileSync("zip", ["-X", "-q", "-9", stagedZip, ...files], {
      cwd: staged,
      env: { ...process.env, TZ: "UTC" },
      stdio: "pipe",
    });
    renameSync(stagedZip, packagePath);
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }

  return { files, packageFileName, packagePath };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  const { files, packageFileName } = buildThemePackage();
  console.log(`Built deterministic theme package dist/${packageFileName} (${files.length} files)`);
}
