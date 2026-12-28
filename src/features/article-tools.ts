import { getPreferredScrollBehavior } from "../common/motion.ts";

export interface ArticleTocItem {
  id: string;
  level: number;
  text: string;
}

const CONTENT_SELECTOR = ".terminal-content";
const HEADING_SELECTOR = "h1, h2, h3";
type TocListener = (items: ArticleTocItem[]) => void;
const tocCache = new WeakMap<Element, ReturnType<typeof createTocIndex>>();

const slugify = (text: string, index: number) =>
  `toc-${
    text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "section"
  }-${index + 1}`;

function indexHeadings(content: Element): ArticleTocItem[] {
  const headings = Array.from(content.querySelectorAll<HTMLHeadingElement>(HEADING_SELECTOR));
  if (headings.length === 0) return [];

  const headingSet = new Set<Element>(headings);
  const reserved = new Map<string, HTMLHeadingElement>();
  for (const h of headings) {
    if (h.id && !reserved.has(h.id)) reserved.set(h.id, h);
  }

  const seen = new Set<string>();
  const nextSuffix = new Map<string, number>();
  let externalIds: Set<string> | null = null;
  const isTaken = (id: string, self: HTMLHeadingElement) => {
    if (seen.has(id)) return true;
    const owner = reserved.get(id);
    if (owner && owner !== self) return true;
    if (!externalIds) {
      externalIds = new Set();
      for (const el of content.ownerDocument.querySelectorAll("[id]")) {
        if (el.id && !headingSet.has(el)) externalIds.add(el.id);
      }
    }
    return externalIds.has(id);
  };

  const items: ArticleTocItem[] = [];
  headings.forEach((heading, index) => {
    const text = heading.textContent?.trim() ?? "";
    if (!text) {
      if (heading.id) seen.add(heading.id);
      return;
    }
    if (!heading.id || isTaken(heading.id, heading)) {
      const base = heading.id || slugify(text, index);
      let id = base;
      let suffix = nextSuffix.get(base) ?? 2;
      while (isTaken(id, heading)) id = `${base}-${suffix++}`;
      nextSuffix.set(base, suffix);
      heading.id = id;
    }
    seen.add(heading.id);
    items.push({ id: heading.id, level: Number(heading.tagName.slice(1)), text });
  });
  return items;
}

const containsHeading = (node: Node) =>
  node instanceof Element && (node.matches(HEADING_SELECTOR) || node.querySelector(HEADING_SELECTOR) !== null);

function changesToc(content: Element, { type, target, addedNodes, removedNodes }: MutationRecord) {
  if (type === "attributes") return target !== content && (target as Element).matches(HEADING_SELECTOR);
  const el = target instanceof Element ? target : target.parentElement;
  const heading = el?.closest(HEADING_SELECTOR);
  return (
    (heading && heading !== content && content.contains(heading)) ||
    Array.from(addedNodes).some(containsHeading) ||
    Array.from(removedNodes).some(containsHeading)
  );
}

function createTocIndex(content: Element) {
  const listeners = new Set<TocListener>();
  let items = indexHeadings(content);
  const hasChanges = (records: MutationRecord[]) => records.some((r) => changesToc(content, r));
  const dispose = () => (observer.disconnect(), tocCache.delete(content));
  const refresh = () => {
    const next = indexHeadings(content);
    observer.takeRecords();
    if (
      next.length === items.length &&
      next.every((n, i) => n.id === items[i].id && n.level === items[i].level && n.text === items[i].text)
    ) {
      return;
    }
    items = next;
    for (const fn of listeners) fn(items);
  };
  const observer = new MutationObserver((records) => {
    if (!hasChanges(records)) return;
    if (listeners.size > 0) refresh();
    else dispose();
  });
  observer.observe(content, { subtree: true, childList: true, characterData: true, attributeFilter: ["id"] });

  const read = () => {
    if (hasChanges(observer.takeRecords())) refresh();
    return items;
  };
  return {
    read,
    subscribe(listener: TocListener) {
      const current = read();
      listeners.add(listener);
      listener(current);
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) dispose();
      };
    },
  };
}

function getTocIndex(content: Element) {
  let cached = tocCache.get(content);
  if (!cached) tocCache.set(content, (cached = createTocIndex(content)));
  return cached;
}

export function getArticleToc(
  content = document.getElementById("main")?.querySelector(CONTENT_SELECTOR) ??
    document.querySelector(CONTENT_SELECTOR),
): ArticleTocItem[] {
  return content ? getTocIndex(content).read() : [];
}

export const observeArticleToc = (content: Element, listener: TocListener) => getTocIndex(content).subscribe(listener);

export function formatArticleToc(items?: ArticleTocItem[]) {
  if (window.haloData?.pageType !== "post") return "toc: only available on post pages";
  const headings = items ?? getArticleToc();
  if (headings.length === 0) return "toc: no headings found in this article";
  return headings.map((h, i) => `${String(i + 1).padStart(2, "0")}. ${h.level > 2 ? "  " : ""}${h.text}`).join("\n");
}

export function scrollToArticleHeading(index: number): string | null {
  if (window.haloData?.pageType !== "post") return "jump: only available on post pages";
  const target = getArticleToc()[index - 1];
  if (!target) return `jump: heading ${index} not found`;
  document.getElementById(target.id)?.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: "start" });
  return null;
}

export const scrollMainToTop = () =>
  document.getElementById("main")?.scrollTo({ behavior: getPreferredScrollBehavior(), top: 0 });

export function scrollMainToBottom() {
  const main = document.getElementById("main");
  main?.scrollTo({ behavior: getPreferredScrollBehavior(), top: main.scrollHeight });
}

export async function copyArticleLink() {
  if (window.haloData?.pageType !== "post") return "copy: only available on post pages";
  const url = new URL(window.haloData.currentPost?.permalink || window.location.href, window.location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    return "Copied current article link.";
  } catch {
    return `Copy unavailable. Link: ${url}`;
  }
}
