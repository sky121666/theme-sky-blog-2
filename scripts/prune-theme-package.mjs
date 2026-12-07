import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_EXCLUDE_ENTRIES, rewriteZipDeterministically } from "./package-verification.mjs";
import { readThemeMetadata, readThemePackageName } from "./workflow-rules.mjs";

const packageFileName = readThemePackageName();
const packagePath = join("dist", packageFileName);
if (!existsSync(packagePath)) throw new Error(`Theme package not found: ${packagePath}`);

const { name: themeName } = readThemeMetadata();
for (const entry of readdirSync("dist", { withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => e.name)) {
  if (entry.startsWith(`${themeName}-`) && entry.endsWith(".zip") && entry !== packageFileName) {
    unlinkSync(join("dist", entry));
    console.log(`Removed stale theme package dist/${entry}`);
  }
}

for (const entry of PACKAGE_EXCLUDE_ENTRIES) {
  try {
    execFileSync("zip", ["-q", "-d", packagePath, entry], { stdio: "pipe" });
    console.log(`Removed ${entry} from ${packagePath}`);
  } catch (error) {
    if (error.status !== 12) throw error;
  }
}

rewriteZipDeterministically(packagePath);
console.log(`Normalized ${packagePath} for reproducible release builds`);
