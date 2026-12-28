import { logError } from "./logger.ts";
import { resolveNavigationUrl } from "./navigation-policy.ts";
import { dispatchRuntimeStatus } from "./runtime-events.ts";
import type {
  HaloCurrentRef,
  HaloData,
  HaloPageDataPayload,
  HaloPageType,
  HaloPostRecord,
  HaloTaxonomyRecord,
} from "./types.ts";

const POSTS_API = "/apis/api.content.halo.run/v1alpha1/posts?sort=spec.publishTime%2Cdesc";
const HOME_POST_PAGE_SIZE = 50;
const HOME_POST_CACHE_TTL_MS = 5 * 60 * 1000;
const VALID_PAGE_TYPES = new Set<HaloPageType>([
  "archives",
  "author",
  "categories",
  "category",
  "index",
  "page",
  "post",
  "tag",
  "tags",
]);

let cachedHomePosts: HaloPostRecord[] = [];
let cachedHomePostsAt = 0;
let homePostsEpoch = 0;
let fetchInFlight: Promise<HaloPostRecord[]> | null = null;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isPostRecord = (v: unknown): v is HaloPostRecord =>
  isRecord(v) && ("metadata" in v || "spec" in v || "status" in v);
const getPostKey = (p?: HaloPostRecord) =>
  p?.metadata?.name || p?.status?.permalink || p?.spec?.slug || p?.spec?.title || null;
const ensureUrl = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v : fallback);
const normalizeRef = (r?: HaloCurrentRef | null) =>
  r && (r.displayName || r.name || r.permalink || r.slug || r.title) ? r : null;

function normalizeCurrentPosts(value: unknown, pageType: HaloPageType): HaloPostRecord[] {
  if (!Array.isArray(value)) return [];
  if (pageType !== "archives") return value.filter(isPostRecord);
  return value.flatMap((year) => {
    if (isPostRecord(year)) return [year];
    if (!isRecord(year) || !Array.isArray(year.months)) return [];
    return year.months.flatMap((m) => (isRecord(m) && Array.isArray(m.posts) ? m.posts.filter(isPostRecord) : []));
  });
}

function readCurrentPostsFromDocument(): HaloPostRecord[] {
  const main = document.getElementById("main");
  if (!main) return [];
  const seen = new Set<string>();
  return Array.from(main.querySelectorAll<HTMLElement>("[data-post-record]")).flatMap((el) => {
    const read = (k: keyof DOMStringMap) => el.dataset[k]?.trim() || null;
    const post: HaloPostRecord = {
      metadata: { creationTimestamp: read("postCreatedAt"), name: read("postName") },
      spec: {
        owner: read("postOwner"),
        publishTime: read("postPublishedAt"),
        slug: read("postSlug"),
        title: read("postTitle"),
      },
      status: { permalink: read("postPermalink") },
    };
    const key = getPostKey(post);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [post];
  });
}

function getTaxonomyKey(item: HaloTaxonomyRecord) {
  return item.metadata?.name || item.status?.permalink || item.spec?.slug || item.spec?.displayName || null;
}

function readTaxonomiesFromRoot(root: ParentNode, kind: "category" | "tag"): HaloTaxonomyRecord[] | null {
  const container = root instanceof Document ? (root.getElementById("main") ?? root) : root;
  const nodes = container.querySelectorAll<HTMLElement>(`li[data-taxonomy-record="${kind}"]`);
  if (nodes.length === 0) return null;
  const seen = new Set<string>();
  const items: HaloTaxonomyRecord[] = [];
  for (const el of nodes) {
    const read = (k: keyof DOMStringMap) => el.dataset[k]?.trim() || null;
    const rawCount = read("taxonomyCount");
    const parsedCount = rawCount === null ? null : Number.parseInt(rawCount, 10);
    const postCount = parsedCount !== null && Number.isFinite(parsedCount) && parsedCount >= 0 ? parsedCount : 0;
    const item: HaloTaxonomyRecord = {
      metadata: { creationTimestamp: read("taxonomyCreated"), name: read("taxonomyName") },
      postCount,
      spec: { displayName: read("taxonomyDisplayName"), slug: read("taxonomySlug") },
      status: { permalink: read("taxonomyPermalink") },
    };
    const key = getTaxonomyKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  return items.length > 0 ? items : null;
}

function inferTaxonomyRoot(items: HaloTaxonomyRecord[], fallback: string) {
  const first = items[0];
  const permalink = first?.status?.permalink?.replace(/\/$/, "");
  const slug = first?.spec?.slug ?? first?.metadata?.name;
  return permalink && slug && permalink.endsWith(`/${slug}`) ? permalink.slice(0, -slug.length - 1) : fallback;
}

export function readPageDataFromDocument(root: ParentNode = document) {
  const el = root.querySelector("#halo-page-data");
  const raw = el instanceof HTMLScriptElement ? el.textContent?.trim() : "";
  if (!raw) return null;
  try {
    const payload = JSON.parse(raw) as Partial<HaloPageDataPayload>;
    if (payload.categories == null) {
      const domCategories = readTaxonomiesFromRoot(root, "category");
      if (domCategories) payload.categories = domCategories;
    }
    if (payload.tags == null) {
      const domTags = readTaxonomiesFromRoot(root, "tag");
      if (domTags) payload.tags = domTags;
    }
    return payload;
  } catch (error) {
    logError("Failed to parse halo page data.", error);
    return null;
  }
}

export function syncHaloDataFromDocument(payload = readPageDataFromDocument()) {
  if (!payload) {
    window.haloData = undefined;
    return undefined;
  }
  const pageType = VALID_PAGE_TYPES.has(payload.pageType as HaloPageType)
    ? (payload.pageType as HaloPageType)
    : "unknown";
  const currentPosts = Array.isArray(payload.currentPosts)
    ? normalizeCurrentPosts(payload.currentPosts, pageType)
    : readCurrentPostsFromDocument();
  const domCategories = Array.isArray(payload.categories) ? null : readTaxonomiesFromRoot(document, "category");
  const domTags = Array.isArray(payload.tags) ? null : readTaxonomiesFromRoot(document, "tag");
  const categories = Array.isArray(payload.categories) ? payload.categories : (domCategories ?? []);
  const tags = Array.isArray(payload.tags) ? payload.tags : (domTags ?? []);
  const homeUrl = ensureUrl(payload.urls?.home, "/");

  const resolvedHome = resolveNavigationUrl(homeUrl, window.location.href);
  if (pageType === "index" && resolvedHome && window.location.pathname === resolvedHome.pathname) {
    const matchesPrefix =
      currentPosts.length > 0 &&
      currentPosts.length <= cachedHomePosts.length &&
      currentPosts.every(
        (p, i) =>
          getPostKey(p) === getPostKey(cachedHomePosts[i]) &&
          p.spec?.title === cachedHomePosts[i]?.spec?.title &&
          p.spec?.slug === cachedHomePosts[i]?.spec?.slug &&
          p.status?.permalink === cachedHomePosts[i]?.status?.permalink,
      );
    if (!matchesPrefix) {
      cachedHomePosts = [...currentPosts];
      cachedHomePostsAt = 0;
      homePostsEpoch += 1;
      fetchInFlight = null;
    }
  }

  const haloData: HaloData = {
    categories,
    categoriesLoaded: Array.isArray(payload.categories) || domCategories !== null || pageType === "categories",
    currentAuthor: normalizeRef(payload.currentAuthor),
    currentCategory: normalizeRef(payload.currentCategory),
    currentPage: normalizeRef(payload.currentPage),
    currentPost: normalizeRef(payload.currentPost),
    currentPosts,
    currentTag: normalizeRef(payload.currentTag),
    homePosts: cachedHomePosts,
    nextPost: payload.nextPost ?? null,
    pageType,
    pagination: payload.pagination,
    prevPost: payload.prevPost ?? null,
    tags,
    tagsLoaded: Array.isArray(payload.tags) || domTags !== null || pageType === "tags",
    urls: {
      archives: ensureUrl(payload.urls?.archives, "/archives"),
      categories: ensureUrl(payload.urls?.categories, inferTaxonomyRoot(categories, "/categories")),
      home: homeUrl,
      tags: ensureUrl(payload.urls?.tags, inferTaxonomyRoot(tags, "/tags")),
    },
    user: typeof payload.user === "string" ? payload.user : "guest",
  };
  window.haloData = haloData;
  return haloData;
}

export async function fetchRecentHomePosts(signal?: AbortSignal): Promise<HaloPostRecord[]> {
  const res = await fetch(`${POSTS_API}&page=1&size=${HOME_POST_PAGE_SIZE}`, { signal });
  if (!res.ok) throw new Error(`Content API returned HTTP ${res.status}.`);
  const data = (await res.json()) as { items?: HaloPostRecord[] };
  if (!Array.isArray(data.items)) throw new Error("Content API response does not contain an items array.");

  const seen = new Set<string>();
  return data.items
    .map((item) => ({
      metadata: { creationTimestamp: item.metadata?.creationTimestamp ?? null, name: item.metadata?.name ?? null },
      spec: {
        owner: item.spec?.owner ?? null,
        publishTime: item.spec?.publishTime ?? null,
        slug: item.spec?.slug ?? null,
        title: item.spec?.title ?? null,
      },
      status: { permalink: item.status?.permalink ?? null },
    }))
    .filter((post) => {
      const key = getPostKey(post);
      return Boolean(key && !seen.has(key) && seen.add(key));
    });
}

export function ensureHomePostsLoaded(): Promise<HaloPostRecord[]> {
  if (cachedHomePostsAt > 0 && Date.now() - cachedHomePostsAt < HOME_POST_CACHE_TTL_MS)
    return Promise.resolve(cachedHomePosts);
  if (fetchInFlight) return fetchInFlight;

  const epoch = homePostsEpoch;
  const request = fetchRecentHomePosts()
    .then((posts) => {
      if (epoch !== homePostsEpoch) return cachedHomePosts;
      cachedHomePosts = posts;
      cachedHomePostsAt = Date.now();
      if (window.haloData) window.haloData.homePosts = posts;
      return posts;
    })
    .catch((error) => {
      if (epoch !== homePostsEpoch) return cachedHomePosts;
      logError("Failed to refresh home posts.", error);
      dispatchRuntimeStatus({
        level: "warning",
        message: "Unable to refresh the post list. Cached data will remain available.",
      });
      return cachedHomePosts;
    })
    .finally(() => {
      if (fetchInFlight === request) fetchInFlight = null;
    });
  fetchInFlight = request;
  return request;
}
