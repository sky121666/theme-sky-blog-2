import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import {
  REQUIRED_PACKAGE_FILES,
  createPackageIntegrityRecord,
  parseZipCentralDirectory,
  readZipEntryText,
  validatePackageEntries,
  validatePackageMetadata,
  validatePackageSelection,
} from "./package-verification.mjs";
import { parseThemeMetadata, readArgument, readThemeMetadata, readThemePackageName } from "./workflow-rules.mjs";

const packagePath = join("dist", readThemePackageName());
const packageFileName = basename(packagePath);
const expectedTheme = readThemeMetadata();
const packageManifest = JSON.parse(readFileSync("package.json", "utf8"));
const allowHistorical = !process.argv.includes("--strict-dist");

const integrityDirectory = readArgument("--write-integrity");
const shouldWriteIntegrity = process.argv.some(
  (argument) => argument === "--write-integrity" || argument.startsWith("--write-integrity="),
);
const shouldWriteGitHubOutput = process.argv.includes("--github-output");

if (shouldWriteIntegrity && !integrityDirectory) {
  throw new Error("--write-integrity requires a target directory");
}

if (!existsSync(packagePath)) {
  throw new Error(`Theme package not found: ${packagePath}`);
}

function fail(errors) {
  if (errors.length === 0) {
    return;
  }

  console.error(`Theme package verification failed for ${packagePath}:`);
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

async function runArchiveCheck(command, args) {
  const child = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"] });
  try {
    const [code, signal] = await once(child, "close");
    if (code !== 0) {
      throw new Error(`${command} ${args.join(" ")} failed (${signal ?? `exit ${code}`})`);
    }
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Missing ${command} command. Install unzip or run this check in CI.`, { cause: error });
    }
    throw error;
  }
}

const distPackageNames = readdirSync("dist", { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".zip"))
  .map((entry) => entry.name);
fail(validatePackageSelection({ allowHistorical, distPackageNames, expectedPackageName: packageFileName }));

// Run CRC integrity check concurrently with in-memory Central Directory parsing & SHA-256 hashing.
const crcCheckPromise = runArchiveCheck("unzip", ["-tqq", packagePath]);
const zipBuffer = readFileSync(packagePath);
const cdEntries = parseZipCentralDirectory(zipBuffer);
const entries = cdEntries.map((entry) => entry.name);
fail(validatePackageEntries(entries));

const entryMap = new Map(cdEntries.map((entry) => [entry.name, entry]));
const themeEntry = entryMap.get("theme.yaml");
if (!themeEntry) {
  fail(["Missing required package file: theme.yaml"]);
}
const packagedTheme = parseThemeMetadata(readZipEntryText(zipBuffer, themeEntry), `${packagePath}:theme.yaml`);

const assetSizes = {};
for (const asset of REQUIRED_PACKAGE_FILES.filter((entry) => entry.startsWith("templates/assets/"))) {
  assetSizes[asset] = entryMap.get(asset)?.uncompressedSize ?? 0;
}
const figletChunkEntry = cdEntries.find((entry) => /^templates\/assets\/figlet-[^/]+\.js$/.test(entry.name));
const figletChunkBytes = figletChunkEntry?.uncompressedSize ?? 0;

fail(
  validatePackageMetadata({
    assetSizes,
    expectedName: expectedTheme.name,
    expectedPackageName: readThemePackageName(),
    expectedVersion: expectedTheme.version,
    figletChunkBytes,
    packageFileName,
    packageBytes: zipBuffer.byteLength,
    packageManifest,
    packagedTheme,
  }),
);

const packageSha256 = createHash("sha256").update(zipBuffer).digest("hex");
await crcCheckPromise;

const integrityRecord = createPackageIntegrityRecord({
  packagePath: `dist/${packageFileName}`,
  sha256: packageSha256,
});

if (shouldWriteIntegrity) {
  mkdirSync(integrityDirectory, { recursive: true });
  writeFileSync(join(integrityDirectory, "SHA256SUMS"), integrityRecord, "utf8");
}

if (shouldWriteGitHubOutput) {
  const githubOutput = process.env.GITHUB_OUTPUT;
  if (!githubOutput) {
    throw new Error("--github-output requires the GITHUB_OUTPUT environment variable");
  }
  appendFileSync(githubOutput, `package-name=${packageFileName}\npackage-sha256=${packageSha256}\n`, "utf8");
}

console.log(`Theme package contents verified: ${packagePath} (sha256: ${packageSha256})`);
