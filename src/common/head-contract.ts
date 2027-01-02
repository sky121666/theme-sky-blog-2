import { resolveNavigationUrl } from "./navigation-policy.ts";
import type { HaloPageType } from "./types.ts";

const THEME_NAVIGATION_STYLE_ATTRIBUTE = "data-theme-navigation-style";
const THEME_ROUTES = new Set<HaloPageType>([
  "index",
  "archives",
  "categories",
  "category",
  "tags",
  "tag",
  "author",
  "post",
  "page",
]);
/* @halo-contract plugin=PluginLightGallery surface=script-injection contract=1.2.1 */
const LG_ROOT = "/plugins/PluginLightGallery/assets/static/";
const LG_INIT =
  `document.addEventListener("DOMContentLoaded",function(){document.querySelectorAll(\`#article-content img\`)?.forEach(function(node){if(node){node.dataset.src=node.src;}const galleries=document.querySelectorAll(\`#article-content\`);if(galleries.length>0){galleries.forEach(function(node){lightGallery(node,{selector:"img",});});}});});`.replace(
    /\s+/g,
    "",
  );

/* @halo-contract plugin=PluginContactForm surface=script-injection contract=2.2.0 */
export function findReusedContactFormLoader(currentHead: HTMLHeadElement, nextHead: HTMLHeadElement, origin: string) {
  const owner = 'script[src="/contact-form/embed.js"]';
  const path = "/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js";
  const sel = `script[defer][src*="${path}?build="]`;
  const loader = currentHead.querySelector<HTMLScriptElement>(sel);
  if (!loader) return undefined;
  const src = resolveNavigationUrl(loader.getAttribute("src")!, origin);
  return src?.origin === origin &&
    src.pathname === path &&
    currentHead.querySelector(owner) &&
    nextHead.querySelector(owner) &&
    !nextHead.querySelector(sel)
    ? loader
    : undefined;
}

export function findUnusedLightGalleryResources(nextDoc: Document, pageUrl: URL) {
  if (nextDoc.getElementById("article-content") || document.getElementById("article-content")) return [];
  const init = Array.from(nextDoc.head.querySelectorAll("script:not([src])")).find((s) => {
    const type = s.getAttribute("type")?.trim().toLowerCase();
    return (
      (!type || type === "text/javascript") &&
      s.getAttributeNames().every((n) => n === "type" || n === "nonce") &&
      s.textContent?.replace(/\s+/g, "") === LG_INIT
    );
  });
  if (!init) return [];
  const specs = [
    ['link[rel="stylesheet"][href]', "href", "css/lightgallery.min.css", ["href", "rel"]],
    ["script[defer][src]", "src", "js/lightgallery.min.js", ["src", "defer", "nonce"]],
    ["script[defer][src]", "src", "js/plugins/zoom/lg-zoom.min.js", ["src", "defer", "nonce"]],
  ] as const;
  const out: Element[] = [init];
  for (const [sel, attr, sub, allowed] of specs) {
    const expectedPath = new URL(LG_ROOT + sub, pageUrl).pathname;
    const node = Array.from(nextDoc.head.querySelectorAll(sel)).find((n) => {
      if (!n.getAttributeNames().every((a) => (allowed as readonly string[]).includes(a))) return false;
      const resolved = resolveNavigationUrl(n.getAttribute(attr)!, pageUrl);
      return resolved?.origin === pageUrl.origin && resolved.pathname === expectedPath && !resolved.hash;
    });
    if (!node) return [];
    out.push(node);
  }
  return out;
}

/* @halo-contract plugin=plugin-ncm surface=script-injection,js-api,custom:music-card contract=1.0.13 */
const CARD_ROOT = "/plugins/plugin-ncm/assets/static/";
function findMusicCardAssets(head: HTMLHeadElement, pageUrl: URL) {
  const styles = head.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"][href*="/plugin-ncm/assets/static/card.css"]',
  );
  const scripts = head.querySelectorAll<HTMLScriptElement>('script[defer][src*="/plugin-ncm/assets/static/card.js"]');
  if (styles.length !== 1 || scripts.length !== 1) return null;
  const [stylesheet] = styles;
  const [script] = scripts;
  const cssUrl = resolveNavigationUrl(stylesheet.getAttribute("href") ?? "", pageUrl);
  const scriptUrl = resolveNavigationUrl(script.getAttribute("src") ?? "", pageUrl);
  const musicPageEnabled = script.getAttribute("data-music-page-enabled");
  const attrs = ["defer", "nonce", "src", "data-music-card-api", "data-legacy-card-api", "data-music-page-enabled"];
  if (
    script.dataset.musicCardApi !== "/music/v1/cards/" ||
    script.dataset.legacyCardApi !== "/music/card/" ||
    (musicPageEnabled !== "true" && musicPageEnabled !== "false") ||
    cssUrl?.origin !== pageUrl.origin ||
    scriptUrl?.origin !== pageUrl.origin ||
    cssUrl.pathname !== CARD_ROOT + "card.css" ||
    scriptUrl.pathname !== CARD_ROOT + "card.js" ||
    !cssUrl.searchParams.get("v") ||
    cssUrl.search !== scriptUrl.search ||
    cssUrl.hash ||
    scriptUrl.hash ||
    stylesheet.getAttributeNames().some((n) => !["rel", "href"].includes(n)) ||
    script.getAttributeNames().some((n) => !attrs.includes(n))
  )
    return null;
  return { stylesheet, script, cssUrl: cssUrl.href, scriptUrl: scriptUrl.href, musicPageEnabled } as const;
}

export function planMusicCardNavigation(
  nextHead: HTMLHeadElement,
  currentUrl: URL,
  nextUrl: URL,
  pageType: HaloPageType,
) {
  const current = findMusicCardAssets(document.head, currentUrl);
  const next = findMusicCardAssets(nextHead, nextUrl);
  const canReuse =
    current &&
    next &&
    current.musicPageEnabled === next.musicPageEnabled &&
    current.cssUrl === next.cssUrl &&
    current.scriptUrl === next.scriptUrl;
  const canKeep = current && !next && THEME_ROUTES.has(pageType);
  const toLoad = !current && next && (pageType === "post" || pageType === "page") ? next : null;
  return {
    ignoreCurrent: current && (canReuse || canKeep) ? [current.stylesheet, current.script] : [],
    ignoreNext: next && (canReuse || toLoad) ? [next.stylesheet, next.script] : [],
    toLoad,
  };
}

export function loadMusicCardAssets({
  cssUrl,
  scriptUrl,
  musicPageEnabled,
}: {
  cssUrl: string;
  scriptUrl: string;
  musicPageEnabled: "true" | "false";
}) {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: cssUrl });
  const script = Object.assign(document.createElement("script"), { src: scriptUrl, defer: true });
  script.dataset.musicPageEnabled = musicPageEnabled;
  script.dataset.musicCardApi = "/music/v1/cards/";
  script.dataset.legacyCardApi = "/music/card/";
  document.head.append(link, script);
}

/* @halo-contract plugin=seo-tools surface=script-injection contract=1.12.1 */
function isPageMetadataElement(el: Element) {
  const tag = el.tagName.toLowerCase();
  if (tag === "title") return true;
  if (tag === "meta") {
    const n = el.getAttribute("name")?.trim().toLowerCase() ?? "";
    const p = el.getAttribute("property")?.trim().toLowerCase() ?? "";
    return (
      ["author", "description", "keywords", "robots"].includes(n) ||
      n.startsWith("twitter:") ||
      p.startsWith("article:") ||
      p.startsWith("og:") ||
      p.startsWith("profile:") ||
      (!el.hasAttribute("http-equiv") && el.hasAttribute("itemprop"))
    );
  }
  if (tag === "link") {
    const rel = new Set((el.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean));
    return ["alternate", "canonical", "next", "prev"].some((v) => rel.has(v));
  }
  return tag === "script" && el.getAttribute("type")?.trim().toLowerCase() === "application/ld+json";
}

function isInertInlineStyleElement(el: Element) {
  return el.tagName.toLowerCase() === "style" && !el.hasAttribute(THEME_NAVIGATION_STYLE_ATTRIBUTE);
}

/* @halo-contract plugin=shiki surface=script-injection,custom:minimum-halo contract=1.5.2 */
export function getHeadNavigationContractSignatures(root: Document, baseUrl: URL, ignored: readonly Element[] = []) {
  return Array.from(root.head?.children ?? [])
    .filter((el) => !ignored.includes(el) && !isPageMetadataElement(el) && !isInertInlineStyleElement(el))
    .map((el) => {
      const clone = el.cloneNode(true) as Element;
      clone.removeAttribute("nonce");
      for (const attr of ["href", "src"]) {
        const val = clone.getAttribute(attr)?.trim();
        if (!val) continue;
        try {
          clone.setAttribute(attr, new URL(val, baseUrl).toString());
        } catch {
          // Keep malformed attribute verbatim.
        }
      }
      return clone.outerHTML;
    });
}

export function headNavigationContractChanged(
  nextDocument: Document,
  nextUrl: URL,
  currentUrl = new URL(window.location.href),
  ignored = { current: [] as Element[], next: [] as Element[] },
) {
  const loader = findReusedContactFormLoader(document.head, nextDocument.head, currentUrl.origin);
  const cur = getHeadNavigationContractSignatures(
    document,
    currentUrl,
    loader ? [...ignored.current, loader] : ignored.current,
  );
  const nxt = getHeadNavigationContractSignatures(nextDocument, nextUrl, ignored.next);
  return cur.length !== nxt.length || cur.some((s, i) => s !== nxt[i]);
}

export function syncPageMetadata(nextDocument: Document) {
  for (const el of Array.from(document.head.children)) {
    if (el.tagName.toLowerCase() !== "title" && isPageMetadataElement(el)) el.remove();
  }
  for (const el of Array.from(nextDocument.head?.children ?? [])) {
    if (el.tagName.toLowerCase() !== "title" && isPageMetadataElement(el))
      document.head.appendChild(document.importNode(el, true));
  }
  for (const attr of ["lang", "dir"]) {
    const val = nextDocument.documentElement.getAttribute(attr);
    if (val) document.documentElement.setAttribute(attr, val);
    else document.documentElement.removeAttribute(attr);
  }
}
