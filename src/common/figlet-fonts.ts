import figletFonts from "../../figlet-fonts.json" with { type: "json" };

type FigletModule = typeof import("figlet").default;

const SUPPORTED_FIGLET_FONTS = figletFonts;
type SupportedFigletFont = (typeof SUPPORTED_FIGLET_FONTS)[number];

const supportedFontSet = new Set<string>(SUPPORTED_FIGLET_FONTS);
const fontLoads = new Map<SupportedFigletFont, Promise<void>>();
let figletPromise: Promise<FigletModule> | null = null;
const THEME_ASSET_PATH = /\/themes\/[^/]+\/assets\/[^/]+\.(?:js|css)$/i;
const GENERIC_ASSET_PATH = /\/assets\/[^/]+\.(?:js|css)$/i;
const initialScript =
  typeof document !== "undefined" && document.currentScript instanceof HTMLScriptElement
    ? document.currentScript
    : null;

function resolveModuleAssetUrl(): URL | null {
  try {
    if (typeof import.meta !== "undefined" && import.meta.url) {
      const url = new URL(import.meta.url);
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        (THEME_ASSET_PATH.test(url.pathname) || GENERIC_ASSET_PATH.test(url.pathname))
      ) {
        return url;
      }
    }
  } catch {
    // Ignore malformed or unsupported import.meta.url.
  }
  return null;
}

function resolveAssetBaseUrl(): URL | null {
  const moduleUrl = resolveModuleAssetUrl();
  if (moduleUrl) return moduleUrl;

  const activeScript = document.currentScript instanceof HTMLScriptElement ? document.currentScript : null;
  for (const script of [activeScript, initialScript]) {
    if (!script?.src || (script === initialScript && !script.isConnected)) continue;
    try {
      const url = new URL(script.src, window.location.href);
      if (THEME_ASSET_PATH.test(url.pathname) || GENERIC_ASSET_PATH.test(url.pathname)) return url;
    } catch {
      // Ignore malformed script src.
    }
  }

  let genericFallback: URL | null = null;
  for (const el of document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
    'script[src], link[rel="stylesheet"][href]',
  )) {
    const raw = el instanceof HTMLScriptElement ? el.getAttribute("src") : el.getAttribute("href");
    if (!raw) continue;
    try {
      const url = new URL(raw, window.location.href);
      if (THEME_ASSET_PATH.test(url.pathname)) return url;
      if (!genericFallback && GENERIC_ASSET_PATH.test(url.pathname)) genericFallback = url;
    } catch {
      // Ignore malformed asset URL.
    }
  }
  return genericFallback;
}

export function getFigletFontUrl(font: SupportedFigletFont): string {
  const base = resolveAssetBaseUrl();
  const url = base
    ? new URL(`fonts/${encodeURIComponent(font)}.flf`, base)
    : new URL(`/assets/fonts/${encodeURIComponent(font)}.flf`, window.location.origin);
  if (base) url.search = base.search;
  return url.toString();
}

export function normalizeFigletFont(font: string): SupportedFigletFont {
  return supportedFontSet.has(font) ? (font as SupportedFigletFont) : "Standard";
}

export function loadFiglet(): Promise<FigletModule> {
  figletPromise ??= import("figlet")
    .then((mod) => mod.default)
    .catch((err: unknown) => {
      figletPromise = null;
      throw err;
    });
  return figletPromise;
}

export function registerFigletFont(font: string): Promise<SupportedFigletFont> {
  const selected = normalizeFigletFont(font);
  const cached = fontLoads.get(selected);
  if (cached) return cached.then(() => selected);

  const load = Promise.all([loadFiglet(), fetch(getFigletFontUrl(selected))])
    .then(async ([figlet, res]) => {
      if (!res.ok) throw new Error(`Figlet font request returned HTTP ${res.status}.`);
      figlet.parseFont(selected, await res.text());
    })
    .catch((err: unknown) => {
      fontLoads.delete(selected);
      throw err;
    });
  fontLoads.set(selected, load);
  return load.then(() => selected);
}
