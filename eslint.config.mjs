import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const NODE_GLOBALS = {
  AbortController: "readonly",
  AbortSignal: "readonly",
  Buffer: "readonly",
  DOMException: "readonly",
  Event: "readonly",
  EventTarget: "readonly",
  FormData: "readonly",
  Headers: "readonly",
  Request: "readonly",
  Response: "readonly",
  TextDecoder: "readonly",
  TextEncoder: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  clearInterval: "readonly",
  clearTimeout: "readonly",
  console: "readonly",
  crypto: "readonly",
  fetch: "readonly",
  performance: "readonly",
  process: "readonly",
  queueMicrotask: "readonly",
  setInterval: "readonly",
  setTimeout: "readonly",
  structuredClone: "readonly",
};

const BROWSER_DOM_GLOBALS = {
  CSSStyleDeclaration: "readonly",
  CustomEvent: "readonly",
  DOMParser: "readonly",
  Document: "readonly",
  DocumentFragment: "readonly",
  Element: "readonly",
  FocusEvent: "readonly",
  HTMLAnchorElement: "readonly",
  HTMLButtonElement: "readonly",
  HTMLElement: "readonly",
  HTMLInputElement: "readonly",
  HTMLLinkElement: "readonly",
  HTMLMetaElement: "readonly",
  HTMLScriptElement: "readonly",
  IntersectionObserver: "readonly",
  KeyboardEvent: "readonly",
  MouseEvent: "readonly",
  MutationObserver: "readonly",
  Node: "readonly",
  NodeList: "readonly",
  PageTransitionEvent: "readonly",
  PointerEvent: "readonly",
  PopStateEvent: "readonly",
  SVGElement: "readonly",
  ShadowRoot: "readonly",
  Text: "readonly",
  cancelAnimationFrame: "readonly",
  document: "readonly",
  getComputedStyle: "readonly",
  history: "readonly",
  location: "readonly",
  navigator: "readonly",
  requestAnimationFrame: "readonly",
  window: "readonly",
};

export default tseslint.config(
  {
    ignores: [
      "dist",
      "node_modules",
      ".git",
      "templates/assets",
      "**/*.min.js",
      ".gradle",
      "build",
      ".playwright-mcp",
      "logs",
      "*.log",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      globals: BROWSER_DOM_GLOBALS,
    },
  },
  {
    files: ["*.{js,mjs,ts}", "scripts/**/*.{js,mjs}"],
    languageOptions: {
      globals: NODE_GLOBALS,
    },
  },
  {
    files: ["scripts/*.test.mjs", "scripts/dom-test-helpers.mjs"],
    languageOptions: {
      globals: {
        ...NODE_GLOBALS,
        ...BROWSER_DOM_GLOBALS,
      },
    },
  },
  {
    files: ["**/*.js", "**/*.cjs", "**/*.mjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-var-requires": "off",
    },
  },
);
