import { ensureHomePostsLoaded } from "../common/page-data.ts";
import type { DirectoryEntry } from "../common/types.ts";
import { openSearchWidget } from "../common/ui-actions.ts";
import {
  getCurrentIndexPageContent,
  getCurrentUser,
  getDirectoryContent,
  getParentPath,
  resolvePath,
  resolveTaxonomyPath,
  safeSegment,
  virtualPathToUrl,
} from "../common/virtual-fs.ts";
import {
  copyArticleLink,
  formatArticleToc,
  scrollMainToBottom,
  scrollMainToTop,
  scrollToArticleHeading,
} from "./article-tools.ts";

export interface CommandResult {
  navigate?: string;
  newPath?: string;
  output?: string;
  showHelp?: boolean;
}
type CommandHandler = (args: string, currentPath: string) => CommandResult | Promise<CommandResult>;
interface CommandDef {
  names: string[];
  handler: CommandHandler;
  description: string;
  page?: "list" | "post";
  argument?: "path" | "optional-path" | "value";
  usage?: string;
  postHelp?: { usage: string; description: string };
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const formattedDates = new Map<string, string>();
const shouldLoadHomePosts = (path: string) =>
  path.startsWith("/") || path.startsWith("~/") || window.haloData?.pageType !== "index";
const DATE_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  month: "short",
};

function getDateFormatter(lang: string): Intl.DateTimeFormat {
  let fmt = dateFormatters.get(lang);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat(lang, DATE_FORMAT_OPTIONS);
    } catch {
      fmt = new Intl.DateTimeFormat("zh-CN", DATE_FORMAT_OPTIONS);
    }
    if (dateFormatters.size >= 16) dateFormatters.clear();
    dateFormatters.set(lang, fmt);
  }
  return fmt;
}

function formatDirectoryDate(value?: string | null): string {
  if (!value) return "—";
  const lang = document.documentElement.lang || "zh-CN";
  const cacheKey = `${lang}|${value}`;
  const cached = formattedDates.get(cacheKey);
  if (cached !== undefined) return cached;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = getDateFormatter(lang).formatToParts(date);
  const part = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const mIdx = parts.findIndex((p) => p.type === "month");
  const mSuffix = parts[mIdx + 1]?.type === "literal" ? parts[mIdx + 1].value.trim() : "";
  const formatted = `${part("month")}${mSuffix} ${part("day")} ${part("hour")}:${part("minute")}`;
  if (formattedDates.size >= 256) formattedDates.clear();
  formattedDates.set(cacheKey, formatted);
  return formatted;
}

async function handleCd(path: string, currentPath: string): Promise<CommandResult> {
  if (!path || path === ".") return {};
  if (path === ".." || path === "../") {
    const parent = getParentPath(currentPath);
    const url = virtualPathToUrl(parent);
    return url ? { navigate: url } : { newPath: parent };
  }
  const targetPath = resolvePath(path, currentPath);
  let url = virtualPathToUrl(targetPath);
  if (!url && targetPath.startsWith("~/blog/") && getParentPath(targetPath) === "~/blog" && shouldLoadHomePosts(path)) {
    await ensureHomePostsLoaded();
    url = virtualPathToUrl(targetPath);
  }
  if (url) return { navigate: url };
  const content = getDirectoryContent(targetPath);
  if (content === undefined) return { output: `cd: '${targetPath}' is not loaded on this page` };
  return content ? { newPath: targetPath } : { output: `cd: no such file or directory: ${path}` };
}

async function handleLs(args: string, currentPath: string): Promise<string> {
  const targetPath = args ? resolveTaxonomyPath(resolvePath(args, currentPath)) : currentPath;
  const currentIndexPage = !args && targetPath === "~/blog" && window.haloData?.pageType === "index";
  if (targetPath === "~/blog" && !currentIndexPage) await ensureHomePostsLoaded();

  let content = currentIndexPage ? getCurrentIndexPageContent() : getDirectoryContent(targetPath);
  if (content === null && args) {
    const parent = getParentPath(targetPath);
    const seg = targetPath.slice(parent.length + 1);
    const match = (item: DirectoryEntry) => safeSegment(item.slug || item.name) === seg;
    const localFiles =
      parent === "~/blog" && window.haloData?.pageType === "index"
        ? getCurrentIndexPageContent().filter((e) => e.type === "file")
        : [];
    let entry = localFiles.find(match) ?? getDirectoryContent(parent)?.find(match);
    if (!entry && parent === "~/blog" && targetPath.startsWith("~/blog/") && shouldLoadHomePosts(args)) {
      await ensureHomePostsLoaded();
      entry = getDirectoryContent(parent)?.find(match);
    }
    if (entry?.type === "file") content = [entry];
    else if (entry?.type === "dir")
      return `ls: '${targetPath}' is not loaded on this page; use 'cd ${targetPath}' to open it`;
  }

  if (content === undefined) return `ls: '${targetPath}' is not loaded on this page; use 'cd ${targetPath}' to open it`;
  if (!content) return `ls: cannot access '${targetPath}': No such file or directory`;
  if (content.length === 0) return "(empty directory)";

  const user = getCurrentUser();
  const lines = content.map((item) => {
    const isDir = item.type === "dir";
    return `${isDir ? "drwxr-xr-x  -" : "-rw-r--r--  4.0K"} ${user}  staff  ${formatDirectoryDate(item.date)}  ${item.name}${isDir ? "/" : ""}`;
  });
  return `Showing ${content.length} ${content.length === 1 ? "entry" : "entries"} ${args ? `in ${targetPath}` : "on this page"}\n${lines.join("\n")}`;
}

function handlePage(next: boolean): CommandResult {
  if (document.querySelector("[data-empty-page]"))
    return { output: "No items on this page. Use the first-page link to return." };
  const pagination = window.haloData?.pagination;
  if (!pagination) return { output: "Pagination not available on this page." };
  const url = next ? pagination.nextUrl : pagination.prevUrl;
  return url ? { navigate: url } : { output: next ? "Already at the last page." : "Already at the first page." };
}

function handleNavPost(dir: "next" | "prev"): CommandResult {
  const url = dir === "next" ? window.haloData?.nextPost : window.haloData?.prevPost;
  return url
    ? { navigate: url }
    : { output: dir === "next" ? "No next article available." : "No previous article available." };
}

function handleJump(args: string): CommandResult {
  const trimmed = args.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return { output: "jump: usage: jump <number>" };
  const output = scrollToArticleHeading(Number(trimmed));
  return output ? { output } : {};
}

const listDirectory: CommandHandler = async (args, path) => ({ output: await handleLs(args, path) });

const commands: CommandDef[] = [
  {
    names: ["cd"],
    handler: handleCd,
    description: "Navigate to path",
    argument: "path",
    usage: "cd <path>",
    postHelp: { usage: "cd ..", description: "Go back to list" },
  },
  {
    names: ["ls", "ll"],
    handler: listDirectory,
    description: "List directory contents",
    page: "list",
    argument: "optional-path",
    usage: "ls",
  },
  { names: ["pd", "npage"], handler: () => handlePage(true), description: "Next page", page: "list" },
  { names: ["pu", "ppage"], handler: () => handlePage(false), description: "Previous page", page: "list" },
  { names: ["next"], handler: () => handleNavPost("next"), description: "Next article", page: "post" },
  { names: ["prev"], handler: () => handleNavPost("prev"), description: "Previous article", page: "post" },
  { names: ["back"], handler: () => (window.history.back(), {}), description: "Browser back" },
  {
    names: ["toc"],
    handler: () => ({ output: formatArticleToc() }),
    description: "Show article table of contents",
    page: "post",
  },
  {
    names: ["jump"],
    handler: handleJump,
    description: "Jump to TOC item number",
    page: "post",
    argument: "value",
    usage: "jump <n>",
  },
  { names: ["top"], handler: () => (scrollMainToTop(), {}), description: "Scroll to top" },
  { names: ["bottom"], handler: () => (scrollMainToBottom(), {}), description: "Scroll to bottom" },
  {
    names: ["copy"],
    handler: async () => ({ output: await copyArticleLink() }),
    description: "Copy article link",
    page: "post",
  },
  { names: ["help"], handler: () => ({ showHelp: true }), description: "Show this help" },
  { names: ["clear"], handler: () => ({}), description: "Clear output" },
  {
    names: ["search"],
    handler: (args) =>
      openSearchWidget()
        ? args
          ? { output: `Search widget opened. Type keyword in the search box: ${args}` }
          : {}
        : { output: "SearchWidget is not loaded. Please install and enable the official Halo search widget plugin." },
    description: "Open search",
    argument: "value",
  },
];

const commandRegistry = new Map(commands.flatMap((c) => c.names.map((n) => [n, c] as const)));
const NAV_HELP = `\n\nNavigation:\n  ↑/↓           - Command history\n  Tab           - Auto-complete\n  Enter         - Execute`;

function formatHelp(title: string, available: CommandDef[], isPost = false) {
  const lines = available.map((c) => {
    const postHelp = isPost ? c.postHelp : undefined;
    const usage = postHelp?.usage ?? c.usage ?? c.names.join(" / ");
    return `  ${usage.padEnd(13)} - ${postHelp?.description ?? c.description}`;
  });
  return `${title}\n${lines.join("\n")}${NAV_HELP}`;
}

const listCommands = commands.filter((c) => c.page !== "post");
const postCommands = commands.filter((c) => c.page !== "list");
const standaloneCommands = commands.filter((c) => !c.page);
export const LIST_HELP = formatHelp("List Page Commands:", listCommands);
export const POST_HELP = formatHelp("Post Page Commands:", postCommands, true);
const STANDALONE_HELP = formatHelp("Standalone Page Commands:", standaloneCommands);

const getContext = (isPost = window.haloData?.pageType === "post") =>
  isPost
    ? { commands: postCommands, help: POST_HELP }
    : window.haloData?.pageType === "page"
      ? { commands: standaloneCommands, help: STANDALONE_HELP }
      : { commands: listCommands, help: LIST_HELP };

export const getCommandHelp = () => getContext().help;
export const supportsPathCompletion = (cmd: string) =>
  ["path", "optional-path"].includes(commandRegistry.get(cmd)?.argument ?? "");
export const isListingCommand = (cmd: string) => commandRegistry.get(cmd.toLowerCase())?.handler === listDirectory;

export function getCommandNameSuggestions(prefix: string, isPost?: boolean): string[] {
  return getContext(isPost).commands.flatMap(({ names, argument }) => {
    const suffix = argument === "path" || argument === "value" ? " " : "";
    return names.filter((n) => n.startsWith(prefix)).map((n) => n + suffix);
  });
}

export async function dispatchCommand(command: string, args: string, currentPath: string): Promise<CommandResult> {
  const handler = commandRegistry.get(command.toLowerCase())?.handler;
  return handler
    ? handler(args, currentPath)
    : { output: `bash: ${command}: command not found. Type 'help' for available commands.` };
}
