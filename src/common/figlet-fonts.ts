import figlet from "figlet";
import figletFonts from "../../figlet-fonts.json";

export const SUPPORTED_FIGLET_FONTS = figletFonts;
export type SupportedFigletFont = (typeof SUPPORTED_FIGLET_FONTS)[number];

const supportedFontSet = new Set<string>(SUPPORTED_FIGLET_FONTS);
const fontLoads = new Map<SupportedFigletFont, Promise<void>>();

function getFontUrl(font: SupportedFigletFont) {
  const current = document.currentScript instanceof HTMLScriptElement ? document.currentScript : null;
  const script = current?.src.includes("/assets/main.iife.js")
    ? current
    : document.querySelector<HTMLScriptElement>('script[src*="/assets/main.iife.js"]');
  const base = script?.src ? new URL(script.src) : null;
  const url = base
    ? new URL(`fonts/${encodeURIComponent(font)}.flf`, base)
    : new URL(`/assets/fonts/${encodeURIComponent(font)}.flf`, window.location.origin);
  if (base) url.search = base.search;
  return url.toString();
}

export function normalizeFigletFont(font: string): SupportedFigletFont {
  return supportedFontSet.has(font) ? (font as SupportedFigletFont) : "Standard";
}

export function registerFigletFont(font: string): Promise<SupportedFigletFont> {
  const selected = normalizeFigletFont(font);
  const cached = fontLoads.get(selected);
  if (cached) return cached.then(() => selected);

  const load = fetch(getFontUrl(selected))
    .then(async (res) => {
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
