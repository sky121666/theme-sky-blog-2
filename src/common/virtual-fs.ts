import type { DirectoryEntry, HaloCurrentRef, HaloPostRecord, HaloTaxonomyRecord } from "./types.ts";

export function safeSegment(value: string | null | undefined, fallback = "unknown") {
  const normalized = (value?.trim() || fallback).replaceAll("/", "-");
  return normalized === "." || normalized === ".." || normalized === "~" ? fallback : normalized;
}
const appendSegment = (root: string, seg: string) =>
  `${root.endsWith("/") ? root.slice(0, -1) : root}/${encodeURIComponent(seg)}`;

export const getTaxonomyName = (item: HaloTaxonomyRecord) =>
  item.spec?.displayName || item.spec?.slug || item.metadata?.name || "unknown";
export const getTaxonomySlug = (item: HaloTaxonomyRecord) =>
  safeSegment(item.spec?.slug || item.metadata?.name || getTaxonomyName(item));
export const getPostName = (item: HaloPostRecord) =>
  item.spec?.title || item.spec?.slug || item.metadata?.name || "untitled";
export const getPostSlug = (item: HaloPostRecord) =>
  safeSegment(item.spec?.slug || item.metadata?.name || getPostName(item), "untitled");
export const getRefSlug = (ref: HaloCurrentRef | null | undefined) =>
  safeSegment(ref?.slug || ref?.title || ref?.displayName || ref?.name || "unknown");
export const getCurrentUser = () => window.haloData?.user || "user";

export function mapPostsToDirectoryEntries(posts: HaloPostRecord[]): DirectoryEntry[] {
  return posts.map((post) => ({
    date: post.spec?.publishTime || post.metadata?.creationTimestamp || null,
    name: getPostName(post),
    permalink: post.status?.permalink || null,
    slug: getPostSlug(post),
    type: "file",
  }));
}

function mapTaxonomies(items: HaloTaxonomyRecord[]): DirectoryEntry[] {
  return items.map((item) => ({
    count: item.postCount || 0,
    date: item.metadata?.creationTimestamp || null,
    name: getTaxonomyName(item),
    permalink: item.status?.permalink || null,
    slug: getTaxonomySlug(item),
    type: "dir",
  }));
}

const getTaxonomyItems = (parentPath: string): HaloTaxonomyRecord[] => {
  const data = window.haloData;
  if (parentPath === "~/blog/categories") return data?.categoriesLoaded ? data.categories || [] : [];
  if (parentPath === "~/blog/tags") return data?.tagsLoaded ? data.tags || [] : [];
  return [];
};

// `ls` prints the display name, so map an exact display name back to its slug. An exact slug wins and an
// ambiguous name is left untouched, which keeps unknown paths and their fallbacks unchanged.
export function resolveTaxonomySegment(parentPath: string, segment: string): string {
  const items = getTaxonomyItems(parentPath);
  const bySlug = items.find((item) => getTaxonomySlug(item) === segment);
  if (bySlug) return getTaxonomySlug(bySlug);
  const byName = items.filter((item) => getTaxonomyName(item) === segment);
  return byName.length === 1 ? getTaxonomySlug(byName[0]) : segment;
}

export function resolveTaxonomyPath(path: string): string {
  const parentPath = getParentPath(path);
  const segment = path.slice(parentPath.length + 1);
  if (!segment) return path;
  const resolved = resolveTaxonomySegment(parentPath, segment);
  return resolved === segment ? path : `${parentPath}/${resolved}`;
}

export function getCurrentIndexPageContent(): DirectoryEntry[] {
  const main = document.getElementById("main");
  const dirs = (getDirectoryContent("~/blog") ?? []).filter(
    (e) => e.type === "dir" && (e.name === "categories" || e.name === "tags") && main?.querySelector(`#link-${e.name}`),
  );
  return [...dirs, ...mapPostsToDirectoryEntries(window.haloData?.currentPosts || [])];
}

export function getDirectoryContent(path: string): DirectoryEntry[] | null | undefined {
  const data = window.haloData;
  if (path === "~/blog") {
    return [
      { ...(data?.categoriesLoaded ? { count: data.categories.length } : {}), name: "categories", type: "dir" },
      { ...(data?.tagsLoaded ? { count: data.tags.length } : {}), name: "tags", type: "dir" },
      { name: "archives", type: "dir" },
      ...mapPostsToDirectoryEntries(data?.homePosts || []),
    ];
  }
  if (path === "~/blog/archives")
    return data?.pageType === "archives" ? mapPostsToDirectoryEntries(data.currentPosts) : null;
  if (path === "~/blog/categories") return data?.categoriesLoaded ? mapTaxonomies(data.categories || []) : undefined;
  if (path === "~/blog/tags") return data?.tagsLoaded ? mapTaxonomies(data.tags || []) : undefined;

  for (const [prefix, type, ref] of [
    ["~/blog/categories/", "category", data?.currentCategory],
    ["~/blog/tags/", "tag", data?.currentTag],
    ["~/blog/authors/", "author", data?.currentAuthor],
  ] as const) {
    if (path.startsWith(prefix)) {
      return data?.pageType === type && getRefSlug(ref) === path.slice(prefix.length)
        ? mapPostsToDirectoryEntries(data.currentPosts)
        : null;
    }
  }
  return null;
}

export function normalizePath(path: string): string {
  const rest =
    path === "~" || path === "~/blog"
      ? ""
      : path.startsWith("~/blog/")
        ? path.slice(7)
        : path.startsWith("~/")
          ? path.slice(2)
          : path.startsWith("/")
            ? path.slice(1)
            : path;

  const stack = ["~", "blog"];
  for (const seg of rest.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 2) stack.pop();
    } else {
      stack.push(seg);
    }
  }
  return stack.join("/");
}

export function resolvePath(target: string, currentPath: string): string {
  if (target.startsWith("/") || target === "~" || target.startsWith("~/")) return normalizePath(target);
  return normalizePath(`${currentPath.endsWith("/") ? currentPath : `${currentPath}/`}${target}`);
}

export function getParentPath(path: string): string {
  const normalized = path === "~/blog" ? path : normalizePath(path);
  if (normalized === "~/blog") return "~/blog";
  const segments = normalized.split("/");
  segments.pop();
  return segments.join("/");
}

export function virtualPathToUrl(path: string): string | null {
  const data = window.haloData;
  if (path === "~/blog") return data?.urls.home || "/";
  if (path === "~/blog/categories") return data?.urls.categories || "/categories";
  if (path === "~/blog/tags") return data?.urls.tags || "/tags";
  if (path === "~/blog/archives") return data?.urls.archives || "/archives";
  if (!path.startsWith("~/blog/")) return null;

  const parentPath = getParentPath(path);
  const segment = path.slice(parentPath.length + 1);
  if (!segment || segment === "." || segment === "..") return null;

  if (parentPath === "~/blog/categories") {
    const key = resolveTaxonomySegment(parentPath, segment);
    return (
      data?.categories?.find((i) => getTaxonomySlug(i) === key)?.status?.permalink ||
      appendSegment(data?.urls.categories || "/categories", key)
    );
  }
  if (parentPath === "~/blog/tags") {
    const key = resolveTaxonomySegment(parentPath, segment);
    return (
      data?.tags?.find((i) => getTaxonomySlug(i) === key)?.status?.permalink ||
      appendSegment(data?.urls.tags || "/tags", key)
    );
  }
  if (parentPath === "~/blog/authors")
    return getRefSlug(data?.currentAuthor) === segment ? data?.currentAuthor?.permalink || null : null;
  if (parentPath === "~/blog/pages") {
    const page = data?.currentPage ?? data?.currentPost;
    return getRefSlug(page) === segment ? page?.permalink || null : null;
  }
  if (parentPath !== "~/blog") {
    return (
      getDirectoryContent(parentPath)?.find((i) => i.type === "file" && safeSegment(i.slug || i.name) === segment)
        ?.permalink || null
    );
  }

  const currentPermalink = getRefSlug(data?.currentPost) === segment ? data?.currentPost?.permalink : null;
  if (data?.currentPost?.slug && currentPermalink) return currentPermalink;
  const findPost = (fn: (p: HaloPostRecord) => boolean) => data?.homePosts?.find(fn) ?? data?.currentPosts?.find(fn);
  const bySlug = findPost(({ spec }) => Boolean(spec?.slug && safeSegment(spec.slug) === segment));
  if (bySlug) return bySlug.status?.permalink || null;
  if (currentPermalink) return currentPermalink;
  return (
    findPost((i) => getPostSlug(i) === segment || safeSegment(getPostName(i)) === segment)?.status?.permalink || null
  );
}

export function syncPathWithUrl(): string {
  const data = window.haloData;
  switch (data?.pageType) {
    case "archives":
      return "~/blog/archives";
    case "author":
      return data.currentAuthor ? `~/blog/authors/${getRefSlug(data.currentAuthor)}` : "~/blog/authors";
    case "categories":
      return "~/blog/categories";
    case "category":
      return `~/blog/categories/${getRefSlug(data.currentCategory)}`;
    case "post":
      return `~/blog/${getRefSlug(data.currentPost)}`;
    case "page": {
      const page = data.currentPage ?? data.currentPost;
      return page ? `~/blog/pages/${getRefSlug(page)}` : "~/blog/pages";
    }
    case "tag":
      return `~/blog/tags/${getRefSlug(data.currentTag)}`;
    case "tags":
      return "~/blog/tags";
    default:
      return "~/blog";
  }
}
