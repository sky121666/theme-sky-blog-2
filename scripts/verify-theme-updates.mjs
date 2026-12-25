import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  collectActionReferences,
  isPinnedActionReference,
  parseThemeMetadata,
  validateFormKitSchema,
  yamlScalarAtPath,
} from "./workflow-rules.mjs";

function listFiles(directory, extension) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(path, extension);
    return entry.isFile() && entry.name.endsWith(extension) ? [path] : [];
  });
}

const checks = [
  {
    file: "theme.yaml",
    message: "theme.yaml and package.json name/version must match and require Halo >=2.28.1",
    test: (content) => {
      const theme = parseThemeMetadata(content);
      const manifest = JSON.parse(readFileSync("package.json", "utf8"));
      const settingName = yamlScalarAtPath(content, ["spec", "settingName"]);
      const settingsName = yamlScalarAtPath(readFileSync("settings.yaml", "utf8"), ["metadata", "name"]);
      return (
        theme.name === manifest.name &&
        theme.version === manifest.version &&
        /^ {2}requires: ["']>=2\.28\.1["']$/m.test(content) &&
        Boolean(settingName && settingName === settingsName) &&
        manifest.engines?.node === ">=24.15.0" &&
        manifest.engines?.pnpm === ">=12.6.0 <13" &&
        !("pjax" in (manifest.dependencies || {})) &&
        !("pjax" in (manifest.devDependencies || {}))
      );
    },
  },
  {
    file: "settings.yaml",
    message: "settings.yaml FormKit fields must have unique ids/names/keys and valid condition references",
    test: (content) => validateFormKitSchema(content).length === 0,
  },
  {
    file: "src/images/theme-icon.png",
    readFile: false,
    message: "theme-icon.png must remain a valid 512x512 PNG",
    test: () => {
      const icon = readFileSync("src/images/theme-icon.png");
      return (
        icon.length > 24 &&
        icon.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        icon.readUInt32BE(16) === 512 &&
        icon.readUInt32BE(20) === 512
      );
    },
  },
  {
    file: ".github/workflows/cd.yaml",
    message: "CD workflow must pin Halo's official reusable workflow SHA and match theme app-id",
    test: (content) => {
      const actions = collectActionReferences(content);
      const [workflow] = actions;
      const themeAppId = yamlScalarAtPath(readFileSync("theme.yaml", "utf8"), [
        "metadata",
        "annotations",
        "store.halo.run/app-id",
      ]);
      return (
        actions.length === 1 &&
        isPinnedActionReference(workflow) &&
        workflow.startsWith("halo-sigs/reusable-workflows/.github/workflows/theme-cd.yaml@") &&
        yamlScalarAtPath(content, ["jobs", "publish", "with", "pnpm-version"]) === "12.29.0" &&
        Boolean(themeAppId) &&
        yamlScalarAtPath(content, ["jobs", "publish", "with", "app-id"]) === themeAppId
      );
    },
  },
  {
    file: "src",
    readFile: false,
    message: "TypeScript sources and HTML templates must not retain any Pjax residue",
    test: () => {
      const pattern = new RegExp("pjax", "i");
      const hasNoPjax = (file) => !pattern.test(readFileSync(file, "utf8"));
      return listFiles("src", ".ts").every(hasNoPjax) && listFiles("templates", ".html").every(hasNoPjax);
    },
  },
  {
    file: "templates",
    readFile: false,
    message: "templates must avoid javascript: URLs, unexpected inline onclick, and unsafe target=_blank links",
    test: () =>
      listFiles("templates", ".html").every((file) => {
        const content = readFileSync(file, "utf8");
        if (content.includes('href="javascript:')) return false;
        if (file !== join("templates", "error", "error.html") && content.includes("onclick=")) return false;
        return [...content.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)].every((match) =>
          /rel="[^"]*\bnoopener\b[^"]*\bnoreferrer\b[^"]*"/.test(match[0]),
        );
      }),
  },
  {
    file: "templates/modules/layout.html",
    message: "authentication links must bypass partial navigation via data-navigation=full",
    test: (content) =>
      /th:href="@\{\/login\}"[\s\S]*?data-navigation="full"/.test(content) &&
      /th:href="@\{\/logout\}"[^>]*data-navigation="full"/.test(content),
  },
  {
    file: "src/styles/base.css",
    message: "base.css must respect prefers-reduced-motion and avoid external font imports",
    test: (content) =>
      content.includes("@media (prefers-reduced-motion: reduce)") &&
      !content.includes("fonts.googleapis.com") &&
      !content.includes("@import url("),
  },
];

let failed = false;
for (const check of checks) {
  const content = check.readFile === false ? "" : readFileSync(check.file, "utf8");
  if (!check.test(content)) {
    failed = true;
    console.error(`FAIL ${check.file}: ${check.message}`);
  }
}

if (failed) process.exit(1);
console.log("Theme update checks passed.");
