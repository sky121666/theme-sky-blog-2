export function normalizeBaseUrl(value) {
  return String(value || "http://127.0.0.1:8090").replace(/\/+$/, "");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function collectAssetVersions(html, themeName) {
  const safeThemeName = escapeRegExp(themeName);
  const pattern = new RegExp(`/themes/${safeThemeName}/assets/main\\.(?:css|iife\\.js)\\?v=([^"'&]+)`, "g");
  return [...html.matchAll(pattern)].map((match) => match[1]);
}

export async function fetchHomeHtml(baseUrl, checkParamName, previewTheme = "") {
  const url = new URL("/", `${baseUrl}/`);
  url.searchParams.set(checkParamName, String(Date.now()));
  if (previewTheme) url.searchParams.set("preview-theme", previewTheme);

  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Cache-Control": "no-cache",
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Runtime page returned ${response.status}`);
  }

  return response.text();
}

export async function resolveRuntimeAssetVersions(baseUrl, themeName, checkParamName, options = {}) {
  const rawPreview = options.previewTheme ?? process.env.HALO_PREVIEW_THEME ?? "";
  const trimmedPreview = String(rawPreview).trim();
  if (trimmedPreview) {
    const targetPreview = trimmedPreview === "1" || trimmedPreview === "true" ? themeName : trimmedPreview;
    const html = await fetchHomeHtml(baseUrl, checkParamName, targetPreview);
    return {
      versions: collectAssetVersions(html, themeName),
      preview: true,
      previewTheme: targetPreview,
    };
  }

  const html = await fetchHomeHtml(baseUrl, checkParamName);
  const versions = collectAssetVersions(html, themeName);
  if (versions.length >= 2) {
    return { versions, preview: false, previewTheme: "" };
  }

  const previewHtml = await fetchHomeHtml(baseUrl, checkParamName, themeName);
  return {
    versions: collectAssetVersions(previewHtml, themeName),
    preview: true,
    previewTheme: themeName,
  };
}
