/**
 * Names no tenant may take. A tenant's config is written as
 * configs/<username>.json, and nginx serves configs/default.json to every
 * subdomain without a tenant, so a tenant called "default" would collide with
 * that fallback. The base domain is the host name of the landing page itself.
 * Extend the list when another file or path joins it.
 */
const RESERVED = new Set(['default', process.env.BASE_DOMAIN || 'blogs.ecency.com']);

export function isReservedTenantName(username: string): boolean {
  return RESERVED.has(username.toLowerCase());
}
