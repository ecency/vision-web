import { Hono } from 'hono';
import { TenantService } from '../services/tenant-service';
import { isPublishableTenant } from '../services/config-service';
import { buildMetaForUri, isForeignPost } from '../services/post-meta';

/**
 * GET /v1/meta/:username?uri=<original request uri>
 *
 * The head snippet nginx's SSI include injects into every served page. The
 * subrequest carries the ORIGINAL request URI, so a post URL unfurls with
 * the post's own title, excerpt and cover while everything else keeps the
 * tenant-level snippet. nginx proxy-caches the answer per tenant and URI and
 * falls back to the on-disk snippet when this endpoint is unreachable, so
 * serving pages never depends on it.
 */
export const metaRoutes = new Hono();

metaRoutes.get('/:username', async (c) => {
  const username = c.req.param('username').toLowerCase();
  const tenant = await TenantService.getByUsername(username);
  // The same gate the served config has: a tenant that is not publishable
  // (expired, suspended, never activated) gets no generated metadata either.
  // 404 sends nginx to its static fallback chain.
  if (!tenant || !isPublishableTenant(tenant)) {
    return c.text('Not found', 404);
  }

  const html = await buildMetaForUri(tenant, c.req.query('uri'));
  c.header('Content-Type', 'text/html; charset=utf-8');
  // The nginx proxy cache in front honors this; direct callers get it too.
  c.header('Cache-Control', 'public, max-age=300');
  return c.body(html);
});

/**
 * GET /v1/meta/:username/home?uri=<original request uri>
 *
 * nginx's auth_request for post pages of community blogs: 403 = the post belongs
 * elsewhere and nginx redirects to ecency.com, 204 = the blog answers. Without a
 * live blog there is nothing to protect, so that is a 204 too.
 */
metaRoutes.get('/:username/home', async (c) => {
  const username = c.req.param('username').toLowerCase();
  const tenant = await TenantService.getByUsername(username);
  const foreign =
    !!tenant && isPublishableTenant(tenant) && (await isForeignPost(tenant, c.req.query('uri')));
  return c.body(null, foreign ? 403 : 204);
});
