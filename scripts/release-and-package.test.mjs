import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

import { buildThemePackage } from "./build-theme-package.mjs";
import {
  REQUIRED_PACKAGE_FILES,
  createPackageIntegrityRecord,
  parseZipCentralDirectory,
  readZipEntryText,
  validatePackageEntries,
  validatePackageIntegrityRecord,
  validatePackageMetadata,
  validatePackageSelection,
} from "./package-verification.mjs";
import { resolveRuntimeAssetVersions } from "./runtime-assets.mjs";
import {
  collectActionReferences,
  isPinnedActionReference,
  parseThemeMetadata,
  validateFormKitSchema,
  validateReleaseState,
  yamlScalarAtPath,
} from "./workflow-rules.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

test("package selection, entries, metadata, and SHA-256 integrity records reject invalid inputs", () => {
  assert.deepEqual(
    validatePackageSelection({
      allowHistorical: false,
      distPackageNames: ["theme-sky-blog-2-1.4.0.zip"],
      expectedPackageName: "theme-sky-blog-2-1.4.0.zip",
    }),
    [],
  );
  assert.equal(
    validatePackageSelection({
      allowHistorical: false,
      distPackageNames: ["a.zip", "b.zip"],
      expectedPackageName: "a.zip",
    }).length,
    1,
  );

  const validEntries = [...REQUIRED_PACKAGE_FILES, "templates/assets/figlet-abc123.js"];
  assert.deepEqual(validatePackageEntries(validEntries), []);
  assert.ok(validatePackageEntries(REQUIRED_PACKAGE_FILES).length >= 1);
  assert.ok(validatePackageEntries([...validEntries, "../escape", "package.json"]).length >= 2);

  const sizes = Object.fromEntries(
    REQUIRED_PACKAGE_FILES.filter((f) => f.startsWith("templates/assets/")).map((f) => [f, 128]),
  );
  assert.deepEqual(
    validatePackageMetadata({
      assetSizes: sizes,
      expectedName: "theme-sky-blog-2",
      expectedPackageName: "theme-sky-blog-2-1.4.0.zip",
      expectedVersion: "1.4.0",
      figletChunkBytes: 256,
      packageBytes: 2048,
      packageFileName: "theme-sky-blog-2-1.4.0.zip",
      packageManifest: { name: "theme-sky-blog-2", version: "1.4.0" },
      packagedTheme: { name: "theme-sky-blog-2", version: "1.4.0" },
    }),
    [],
  );

  const sha = "a".repeat(64);
  const rec = createPackageIntegrityRecord({ packagePath: "dist/theme-sky-blog-2-1.4.0.zip", sha256: sha });
  assert.deepEqual(
    validatePackageIntegrityRecord({
      expectedPackagePath: "dist/theme-sky-blog-2-1.4.0.zip",
      expectedSha256: sha,
      integrityRecord: rec,
    }),
    [],
  );
  assert.ok(
    validatePackageIntegrityRecord({
      expectedPackagePath: "dist/theme-sky-blog-2-1.4.0.zip",
      expectedSha256: sha,
      integrityRecord: "tampered",
    }).length > 0,
  );
});

test("release state, pinned CD workflow actions, and FormKit schema validation hold", () => {
  assert.deepEqual(
    validateReleaseState({
      expectedCommit: "abc",
      headCommit: "abc",
      packageName: "theme-sky-blog-2",
      packageVersion: "1.4.0",
      releaseTag: "v1.4.0",
      tagCommit: "abc",
      themeName: "theme-sky-blog-2",
      themeVersion: "1.4.0",
    }),
    [],
  );
  assert.ok(
    validateReleaseState({
      headCommit: "a",
      packageName: "x",
      packageVersion: "1.0.0",
      releaseTag: "v2",
      tagCommit: "b",
      themeName: "y",
      themeVersion: "bad",
    }).length >= 4,
  );

  const theme = parseThemeMetadata("metadata:\n  name: theme-sky-blog-2\nspec:\n  version: 1.4.0\n");
  assert.equal(theme.version, "1.4.0");
  assert.equal(yamlScalarAtPath("a:\n  b: 'val'\n", ["a", "b"]), "val");
  assert.equal(isPinnedActionReference(`org/repo@${"f".repeat(40)}`), true);
  assert.equal(isPinnedActionReference("org/repo@v1"), false);
  assert.deepEqual(collectActionReferences("jobs:\n  p:\n    uses: org/repo@v1\n"), ["org/repo@v1"]);
  assert.ok(
    validateFormKitSchema(
      "- $formkit: text\n  id: a\n  name: a\n- $formkit: text\n  id: b\n  name: b\n  if: $get(missing).value\n",
    ).length > 0,
  );
});

test("single-pass package builder and ESLint matcher rules handle sources, exclusions, and reproducibility", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "theme-pkg-build-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixtures = {
    "dist/theme-sky-blog-2-0.0.1.zip": "stale",
    "package.json": '{"name":"theme-sky-blog-2"}',
    "settings.yaml": "apiVersion: v1alpha1\n",
    "src/main.ts": "export {};",
    "templates/assets/main.js.map": "sourcemap",
    "templates/index.html": "<main>home</main>",
    "templates/pages/关于 页面.html": "<main>about</main>",
    "theme.yaml": "metadata:\n  name: theme-sky-blog-2\nspec:\n  version: 1.5.2\n",
  };
  for (const [rel, body] of Object.entries(fixtures)) {
    await mkdir(dirname(join(dir, rel)), { recursive: true });
    await writeFile(join(dir, rel), body);
  }
  const first = buildThemePackage({ rootDir: dir });
  assert.deepEqual(first.files, [
    "settings.yaml",
    "templates/index.html",
    "templates/pages/关于 页面.html",
    "theme.yaml",
  ]);
  const zipBytes = await readFile(first.packagePath);
  const digest1 = createHash("sha256").update(zipBytes).digest("hex");
  const second = buildThemePackage({ rootDir: dir });
  const digest2 = createHash("sha256")
    .update(await readFile(second.packagePath))
    .digest("hex");
  assert.equal(digest1, digest2);

  const cdEntries = parseZipCentralDirectory(zipBytes);
  assert.deepEqual(
    cdEntries.map((e) => e.name),
    first.files,
  );
  const themeEntry = cdEntries.find((e) => e.name === "theme.yaml");
  assert.match(readZipEntryText(zipBytes, themeEntry), /version: 1\.5\.2/);

  const eslint = new ESLint({ cwd: root, cache: false, fix: false });
  assert.equal(await eslint.isPathIgnored("src/common/navigation.ts"), false);
  assert.equal(await eslint.isPathIgnored("templates/assets/main.js"), true);
});

test("resolveRuntimeAssetVersions falls back to preview-theme when the theme is not active", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalPreview = process.env.HALO_PREVIEW_THEME;
  delete process.env.HALO_PREVIEW_THEME;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalPreview === undefined) delete process.env.HALO_PREVIEW_THEME;
    else process.env.HALO_PREVIEW_THEME = originalPreview;
  });

  const themeHtml =
    '<link href="/themes/theme-sky-blog-2/assets/main.css?v=1.5.0&r=abc"><script type="module" src="/themes/theme-sky-blog-2/assets/main.js?v=1.5.0&r=def"></script>';
  const otherHtml =
    '<link href="/themes/theme-sky-blog-1/assets/main.css?v=3.0.12"><script src="/themes/theme-sky-blog-1/assets/main.js?v=3.0.12"></script>';

  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(themeHtml, { status: 200 });
  };
  const active = await resolveRuntimeAssetVersions("http://127.0.0.1:8090", "theme-sky-blog-2", "_check");
  assert.deepEqual(active, { versions: ["1.5.0", "1.5.0"], preview: false, previewTheme: "" });
  assert.equal(requestedUrls.length, 1);
  assert.equal(new URL(requestedUrls[0]).searchParams.has("preview-theme"), false);

  requestedUrls.length = 0;
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    const parsed = new URL(String(url));
    return new Response(parsed.searchParams.get("preview-theme") === "theme-sky-blog-2" ? themeHtml : otherHtml, {
      status: 200,
    });
  };
  const preview = await resolveRuntimeAssetVersions("http://127.0.0.1:8090", "theme-sky-blog-2", "_check");
  assert.deepEqual(preview, { versions: ["1.5.0", "1.5.0"], preview: true, previewTheme: "theme-sky-blog-2" });
  assert.equal(requestedUrls.length, 2);
  assert.equal(new URL(requestedUrls[1]).searchParams.get("preview-theme"), "theme-sky-blog-2");

  requestedUrls.length = 0;
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(otherHtml, { status: 200 });
  };
  const missing = await resolveRuntimeAssetVersions("http://127.0.0.1:8090", "theme-sky-blog-2", "_check");
  assert.deepEqual(missing, { versions: [], preview: true, previewTheme: "theme-sky-blog-2" });
  assert.equal(requestedUrls.length, 2);
});
