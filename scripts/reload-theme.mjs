import { existsSync, readFileSync } from "node:fs";
import { normalizeBaseUrl, resolveRuntimeAssetVersions } from "./runtime-assets.mjs";
import { readThemeMetadata } from "./workflow-rules.mjs";

function loadLocalEnv() {
  if (!existsSync(".env.local")) return;
  for (const rawLine of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

async function waitForRuntimeVersion(baseUrl, themeName, expectedVersion, timeoutMs = 30_000) {
  const startedAt = Date.now();
  let lastVersions = [];

  while (Date.now() - startedAt < timeoutMs) {
    const { versions, preview, previewTheme } = await resolveRuntimeAssetVersions(
      baseUrl,
      themeName,
      "_theme_reload_check",
    );
    lastVersions = versions;

    if (versions.length >= 2 && versions.every((version) => version === expectedVersion)) {
      return { preview, previewTheme };
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  throw new Error(
    `Runtime asset version mismatch after reload: expected ${expectedVersion}, got ${[...new Set(lastVersions)].join(", ") || "none"}. Confirm the live-mounted ${themeName} directory and trigger the Reload API again.`,
  );
}

async function main() {
  loadLocalEnv();
  const token = process.env.HALO_PAT;
  if (!token) {
    throw new Error("Missing HALO_PAT environment variable (export HALO_PAT or configure .env.local)");
  }

  const baseUrl = normalizeBaseUrl(process.env.HALO_BASE_URL || process.env.SMOKE_BASE_URL);
  const { name, version } = readThemeMetadata();
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };

  // Halo 2.28.1 ThemeEndpoint.reloadTheme clears TemplateEngineManager cache internally.
  const reloadUrl = `${baseUrl}/apis/api.console.halo.run/v1alpha1/themes/${encodeURIComponent(name)}/reload`;
  console.log(`Reloading theme: ${name}`);
  console.log(`Base URL: ${baseUrl}`);

  const reloadRes = await fetch(reloadUrl, { method: "PUT", headers });
  if (!reloadRes.ok) {
    const body = await reloadRes.text().catch(() => "");
    throw new Error(`Reload API failed: ${reloadRes.status} ${body.slice(0, 200)}`.trim());
  }

  const pageCacheUrl = `${baseUrl}/apis/console.api.cache.halo.run/v1alpha1/caches/page`;
  const cacheRes = await fetch(pageCacheUrl, { method: "DELETE", headers });
  if (cacheRes.ok) {
    console.log("Page cache cleared.");
  } else if (cacheRes.status === 404) {
    console.log("Page cache endpoint unavailable (plugin not enabled); skipped.");
  } else {
    const body = await cacheRes.text().catch(() => "");
    throw new Error(`Page cache clear failed: ${cacheRes.status} ${body.slice(0, 200)}`.trim());
  }

  const { preview, previewTheme } = await waitForRuntimeVersion(baseUrl, name, version);
  console.log(
    `Theme runtime asset version is current: ${version}${preview ? ` (via ?preview-theme=${previewTheme})` : ""}`,
  );
}

main().catch((error) => {
  console.error(`theme reload failed: ${error.message}`);
  process.exit(1);
});
