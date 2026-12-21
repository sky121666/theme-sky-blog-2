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
}

export function cleanupPluginGlobalHosts(doc: Document = document) {
  for (const host of doc.querySelectorAll("body > :is(vote-user-modal, halo-contact-form-auto-display)")) host.remove();
  for (const overlay of doc.querySelectorAll<HTMLElement>(".medium-zoom-overlay")) {
    overlay.click();
    overlay.remove();
  }
  for (const image of doc.querySelectorAll(".medium-zoom-image--opened"))
    image.classList.remove("medium-zoom-image--opened");
}
