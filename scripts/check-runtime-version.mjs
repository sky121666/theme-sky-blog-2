import { normalizeBaseUrl, resolveRuntimeAssetVersions } from "./runtime-assets.mjs";
import { readThemeMetadata } from "./workflow-rules.mjs";

async function main() {
  const { name, version: expectedVersion } = readThemeMetadata();
  const baseUrl = normalizeBaseUrl(process.env.HALO_BASE_URL || process.env.SMOKE_BASE_URL);
  const { versions, preview, previewTheme } = await resolveRuntimeAssetVersions(
    baseUrl,
    name,
    "_runtime_version_check",
  );

  if (versions.length < 2) {
    throw new Error(`Runtime page does not reference ${name} main assets`);
  }

  const staleVersions = versions.filter((version) => version !== expectedVersion);
  if (staleVersions.length > 0) {
    throw new Error(
      `Runtime asset version mismatch: expected ${expectedVersion}, got ${[...new Set(staleVersions)].join(", ")}. Run pnpm reload:theme or trigger Halo Console theme Reload.`,
    );
  }

  console.log(
    `Runtime asset version is current: ${expectedVersion}${preview ? ` (via ?preview-theme=${previewTheme})` : ""}`,
  );
}

main().catch((error) => {
  console.error(`runtime version check failed: ${error.message}`);
  process.exit(1);
});
