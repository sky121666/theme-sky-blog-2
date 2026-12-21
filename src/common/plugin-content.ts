export function enhanceContentImages(root: ParentNode = document) {
  const seen = new Set<Element>();
  for (const img of root.querySelectorAll<HTMLImageElement>(".terminal-content img")) {
    if (img.closest("template, noscript")) continue;
    const content = img.closest(".terminal-content")!;
    if (!seen.has(content)) {
      seen.add(content);
      continue;
    }
    if (!img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
    if (!img.hasAttribute("decoding")) img.setAttribute("decoding", "async");
  }
  for (const img of root.querySelectorAll<HTMLImageElement>("img.lozad:is([data-src], [data-srcset])")) {
    if (img.closest("template, noscript") || img.dataset.loaded === "true") continue;
    const { src, srcset, sizes } = img.dataset;
    if (!src?.trim() && !srcset?.trim()) continue;
    if (!img.closest(".terminal-content") && !img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
    if (sizes?.trim()) img.sizes = sizes;
    if (srcset?.trim()) img.srcset = srcset;
    if (src?.trim()) img.src = src;
    img.dataset.loaded = "true";
    img.classList.add("loaded");
  }
}

export function cleanupPluginGlobalHosts(doc: Document = document) {
  for (const host of doc.querySelectorAll(
    "body > :is(vote-user-modal, content-restrict-answer-modal, content-restrict-mp-modal, content-restrict-pay-modal, halo-contact-form-auto-display)",
  ))
    host.remove();
  for (const overlay of doc.querySelectorAll<HTMLElement>(".medium-zoom-overlay")) {
    overlay.click();
    overlay.remove();
  }
  for (const image of doc.querySelectorAll(".medium-zoom-image--opened"))
    image.classList.remove("medium-zoom-image--opened");
}

export function renderKatexContent(root: ParentNode = document) {
  const katexApi = (
    window as Window & { katex?: { render?: (tex: string, el: HTMLElement, opts?: Record<string, unknown>) => void } }
  ).katex;
  if (typeof katexApi?.render !== "function") return;
  const inline = new Set([".math-inline", "[math-inline]", ".katex--inline"]);
  const display = new Set([".math-display", "[math-display]", ".katex--display"]);
  for (const script of root.querySelectorAll("script:not([src])")) {
    for (const [, raw, mode] of script.textContent.matchAll(
      /\brenderMath\(\s*["']([^\n]*?)["']\s*,\s*(true|false)\s*\)/g,
    )) {
      const selector = raw.trim().replace(/\\?"$/, "");
      (mode === "true" ? display : inline).add(selector);
    }
  }
  for (const selectors of [inline, display]) {
    for (const selector of selectors) {
      let nodes: NodeListOf<HTMLElement>;
      try {
        nodes = root.querySelectorAll<HTMLElement>(selector);
      } catch {
        continue;
      }
      for (const el of nodes) {
        if (
          el.closest("pre, code, shiki-code, template, noscript, script, style") ||
          el.dataset.katexRendered === "true" ||
          el.classList.contains("katex") ||
          el.querySelector(".katex, .katex-display, math")
        )
          continue;
        const source = el.textContent.trim();
        if (!source) continue;
        try {
          katexApi.render(source, el, { displayMode: selectors === display, throwOnError: false });
          el.dataset.katexRendered = "true";
        } catch {
          el.textContent = source;
        }
      }
    }
  }
}

interface Mermaid {
  initialize(options: { startOnLoad: boolean; theme: string }): void;
  run(options: { nodes: HTMLElement[] }): Promise<void>;
}
const mermaidSources = new WeakMap<Element, string>();
const rendering = new WeakSet<Element>();
let loadingMermaid: Promise<void> | undefined;

function loadMermaid() {
  return (loadingMermaid ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/plugins/text-diagram/assets/static/mermaid.min.js";
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("Mermaid unavailable"));
    };
    document.head.append(script);
  }).finally(() => {
    loadingMermaid = undefined;
  }));
}

export async function syncMermaidDiagrams(root: ParentNode = document) {
  const html = document.documentElement;
  const desiredTheme =
    html.classList.contains("color-scheme-dark") || html.dataset.theme === "dark" ? "dark" : "default";
  const pending: HTMLElement[] = [];
  for (const node of root.querySelectorAll<HTMLElement>('text-diagram[data-type="mermaid"]')) {
    if (rendering.has(node)) continue;
    if (!node.querySelector("svg") && node.dataset.processed !== "true") {
      const source = node.textContent.trim();
      if (!source) continue;
      mermaidSources.set(node, source);
    } else if (node.dataset.mermaidTheme && node.dataset.mermaidTheme !== desiredTheme && mermaidSources.has(node)) {
      node.textContent = mermaidSources.get(node)!;
      delete node.dataset.processed;
    } else continue;
    pending.push(node);
    rendering.add(node);
  }
  if (!pending.length) return;
  try {
    const browser = window as Window & { mermaid?: Mermaid };
    if (!browser.mermaid) await loadMermaid();
    const { mermaid } = browser;
    if (typeof mermaid?.initialize !== "function" || typeof mermaid.run !== "function") return;
    mermaid.initialize({ startOnLoad: false, theme: desiredTheme });
    await mermaid.run({ nodes: pending });
    for (const node of pending) node.dataset.mermaidTheme = desiredTheme;
  } catch {
    // Keep source readable and retryable if the plugin fails.
    for (const node of pending) {
      if (node.querySelector("svg")) continue;
      node.textContent = mermaidSources.get(node)!;
      delete node.dataset.processed;
    }
  } finally {
    for (const node of pending) rendering.delete(node);
  }
}
