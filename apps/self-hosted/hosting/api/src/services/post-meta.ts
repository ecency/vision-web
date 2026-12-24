import { catchPostImage } from '@ecency/render-helper';
import { callRPC } from '@ecency/sdk/hive';
import type { Tenant } from '../types';
import { ConfigService, escapeHtml } from './config-service';
import { TenantService } from './tenant-service';
import { canonicalPostUrl, isTenantPost } from './seo-files';
import { excerptOf } from '../utils/excerpt';

/**
 * Per-post head metadata for link unfurls. The SPA sets OG tags client-side,
 * which crawlers do not execute, so post URLs unfurled as the generic site
 * card. The nginx SSI include now asks this service for the ORIGINAL request
 * URI: a post URL answers with the post's own title, excerpt and cover
 * image, anything else with the tenant-level snippet. Everything here lands
 * verbatim in visitor HTML, so every chain-sourced string is escaped.
 */

/** `/@author/permlink` or `/category/@author/permlink`, tolerating a query. */
export function parsePostPath(
  uri: unknown,
): { author: string; permlink: string } | null {
  if (typeof uri !== 'string') return null;
  const path = uri.split(/[?#]/)[0].toLowerCase();
  const match = /^\/+(?:[^/]+\/+)?@([a-z][a-z0-9.-]{2,15})\/+([a-z0-9-]+)[\s/]*$/.exec(
    path,
  );
  if (!match) return null;
  return { author: match[1], permlink: match[2] };
}

interface CachedPost {
  post: any | null;
  at: number;
}

// A small in-process TTL cache in front of the chain call; nginx's proxy
// cache sits above this too, so a hot post costs one RPC per TTL per node.
const POST_TTL_MS = 5 * 60 * 1000;
const POST_CACHE_MAX = 500;
const postCache = new Map<string, CachedPost>();

/** Test seam: module memory otherwise leaks between cases. */
export function resetPostMetaCache(): void {
  postCache.clear();
}

// The SSI subrequest blocks the page's HTML on this endpoint, so the chain
// call gets a hard bound far below the SDK's own retry budget: a slow RPC
// answers as a missing post (tenant snippet) instead of stalling every
// uncached post view. The nginx location carries its own proxy timeouts as
// the second layer.
const RPC_TIMEOUT_MS = 2500;

/**
 * A tenant's own image proxy, when the config carries a valid one. Parsed,
 * not prefix-matched: "https://" or "https://?x" would pass a protocol
 * regex and produce malformed social-image URLs instead of the default
 * proxy. Query and fragment are dropped; a path prefix is kept.
 */
function proxyBaseOf(tenant: Tenant): string | null {
  const configured = (tenant.config as any)?.configuration?.general?.imageProxy;
  if (typeof configured !== 'string') return null;
  try {
    const parsed = new URL(configured);
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) return null;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * render-helper emits proxy URLs on its module-global base, and a
 * multi-tenant server must not flip that global per request. A tenant's
 * configured proxy is honored by rebasing the emitted URL instead: the /p/
 * route is content-addressed by the hash, so the same path answers on any
 * imagehoster deployment.
 */
function rebaseProxyUrl(url: string, customBase: string | null): string {
  if (!customBase) return url;
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.startsWith('/p/')) return url;
    return `${customBase}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

async function getPostCached(author: string, permlink: string): Promise<any | null> {
  const key = `${author}/${permlink}`;
  const hit = postCache.get(key);
  if (hit && Date.now() - hit.at < POST_TTL_MS) return hit.post;

  let post: any | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    post =
      ((await Promise.race([
        callRPC('bridge.get_post', { author, permlink, observer: '' }),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('post meta rpc timeout')),
            RPC_TIMEOUT_MS,
          );
        }),
      ])) as any) ?? null;
  } catch {
    // A chain hiccup or timeout answers like a missing post: the
    // tenant-level snippet. The null is cached like any answer, so a slow
    // chain costs one bounded wait per post per TTL, not one per view.
    post = null;
  } finally {
    clearTimeout(timer);
  }

  if (postCache.size >= POST_CACHE_MAX) {
    // Plain FIFO eviction: insertion order is enough for a bounded cache
    // whose entries all expire in minutes anyway.
    const oldest = postCache.keys().next().value;
    if (oldest !== undefined) postCache.delete(oldest);
  }
  postCache.set(key, { post, at: Date.now() });
  return post;
}

/**
 * Whether a post URL names a post that does not belong on this blog, so nginx
 * can send the reader to ecency.com. A post that can not be looked up stays.
 */
export async function isForeignPost(tenant: Tenant, uri: unknown): Promise<boolean> {
  const parsed = parsePostPath(uri);
  if (!parsed) return false;
  const post = await getPostCached(parsed.author, parsed.permlink);
  if (!post?.category) return false;
  return !isTenantPost(tenant, {
    ...parsed,
    category: post.category,
    community: post.community,
  });
}

/**
 * The head snippet for one post. Falls back to the tenant snippet whenever
 * the URI is not a post or the post cannot be resolved, so this endpoint
 * always answers with something true about the site.
 */
export async function buildMetaForUri(tenant: Tenant, uri: unknown): Promise<string> {
  const parsed = parsePostPath(uri);
  if (!parsed) return ConfigService.buildMetaHtml(tenant);

  const post = await getPostCached(parsed.author, parsed.permlink);
  if (!post || typeof post.title !== 'string' || !post.title.trim()) {
    return ConfigService.buildMetaHtml(tenant);
  }

  const ref = { ...parsed, category: post.category, community: post.community };
  const siteMeta =
    (tenant.config as any)?.configuration?.instanceConfiguration?.meta ?? {};
  const siteName = escapeHtml(
    (typeof siteMeta.title === 'string' && siteMeta.title.trim()) ||
      `${tenant.username} blog`,
  );
  const title = escapeHtml(post.title.trim());
  // parsePostPath constrains the author to [a-z0-9.-], so the fallback text
  // needs no escaping of its own; the excerpt is chain text and gets it.
  const description = escapeHtml(
    excerptOf(post.body) || `A post by @${parsed.author}`,
  );

  // render-helper's own cover extraction and proxying, the same pipeline the
  // apps render with: it understands string-form metadata, entities and code
  // fences, and emits the modern proxy path instead of the legacy sized
  // route that answers with a redirect. Chain-authored, so escaped. `fast`: one
  // process answers for every blog, so it reads the metadata and the text and
  // does not render the whole post for a cover.
  const coverProxied = catchPostImage(post, 1200, 630, 'match', { fast: true });
  const cover = coverProxied
    ? rebaseProxyUrl(coverProxied, proxyBaseOf(tenant))
    : null;
  const ogImage = cover ? escapeHtml(cover) : null;

  const canonical = escapeHtml(
    `${TenantService.getBlogUrl(tenant)}/@${parsed.author}/${parsed.permlink}`,
  );

  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${siteName}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    ...(ogImage
      ? [
          `<meta property="og:image" content="${ogImage}" />`,
          `<meta name="twitter:image" content="${ogImage}" />`,
        ]
      : []),
    `<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}" />`,
    // Same canonical policy as the tenant snippet: the owner's own domain
    // when one is verified and the post is the blog's own, the ecency.com SSR
    // post otherwise.
    `<link rel="canonical" href="${escapeHtml(canonicalPostUrl(tenant, ref))}" />`,
    '',
  ].join('\n');
}
