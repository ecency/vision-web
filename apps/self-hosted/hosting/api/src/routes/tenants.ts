/**
 * Tenant Management Routes
 */

import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { STYLE_TEMPLATES } from '../style-templates';
import { ACCENT_HEX_PATTERN, FONT_PRESET_KEYS } from '../appearance';
import { rateLimit } from '../middleware/rate-limit';
import { db } from '../db/client';
import {
  TenantService,
  COMMUNITY_NAME,
  isReregisterableAbandoned,
  ABANDONED_REREGISTER_QUARANTINE_HOURS,
  CONFIG_RESET_PATH,
  MAX_RESET_PATHS,
} from '../services/tenant-service';
import { MAX_CONFIG_BYTES, mapTenantFromDb } from '../types';
import {
  PAYMENT_ACCOUNT,
  MONTHLY_PRICE_HBD,
  CUSTOM_DOMAIN_MONTHLY_PRICE_HBD,
  customDomainUpgradeHbd,
  hbd,
  hbdAsTimeMs,
} from '../pricing';
import { ConfigService, isPublishableTenant } from '../services/config-service';
import { customDomainCapability } from '../services/subscription';
import { authMiddleware } from '../middleware/auth';
import { subscriptionPaywall, proUpgradePaywall } from '../middleware/x402-paywall';
import { applyX402Upgrade } from '../services/x402-upgrade';
import { withPaymentTargetLock } from '../middleware/payment-target-lock';
import { AuditService, parseClientIp } from '../services/audit-service';
import { ACTIVATED_STATUS_SQL } from '../utils/subscription-status-sql';
import { isReservedTenantName } from '../utils/reserved-tenant-names';

export const tenantRoutes = new Hono();

// Validation schemas
const createTenantSchema = z.object({
  username: z.string().min(3).max(16).regex(/^[a-z][a-z0-9.-]*$/),
  owner: z.string().min(3).max(16).regex(/^[a-z][a-z0-9.-]*$/).optional(),
  config: z.object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    styleTemplate: z.enum(STYLE_TEMPLATES).optional(),
    accent: z.string().regex(ACCENT_HEX_PATTERN, 'accent must be #rgb or #rrggbb').optional(),
    fontPreset: z.enum(FONT_PRESET_KEYS).optional(),
    type: z.enum(['blog', 'community']).optional(),
    communityId: z.string().optional(),
    title: z.string().max(100).optional(),
    description: z.string().max(500).optional(),
  }).optional(),
});

// PATCH accepts either the FULL config document (what the instance's Configuration Editor
// holds: { version, configuration: {...} }) or the legacy flat keys.
//
// Which one applies is decided by the PRESENCE of `configuration`, NOT by trying both. A
// z.union does the latter: a full document that fails validation for any reason falls through
// to the flat schema, and because every flat key is optional that schema matches any object and
// strips it to {}. The route then merged nothing and answered 200 "Configuration updated" while
// the save was discarded. Clearing the Version field (the number input sends null, which is not
// an optional int) was enough to trigger it.
const fullConfigDocSchema = z.object({
  version: z.number().int().optional(),
  configuration: z.record(z.string(), z.any()),
});
// Kept for callers that send flat keys: create/signup uses this vocabulary, and the PATCH has
// accepted it since before the Configuration Editor existed. A flat body carries no
// `configuration` key, so it is unambiguous.
const flatConfigUpdateSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  styleTemplate: z.enum(STYLE_TEMPLATES).optional(),
  accent: z.string().regex(ACCENT_HEX_PATTERN, 'accent must be #rgb or #rrggbb').optional(),
  fontPreset: z.enum(FONT_PRESET_KEYS).optional(),
  title: z.string().max(100).optional(),
  description: z.string().max(500).optional(),
});
// Only the container is validated here (an object, not an array or a scalar); the branch schema
// above does the real work once the handler knows which document this is.
//
// `reset` names stored values to drop before the document is merged in, which is how a value
// stored with the wrong type is repaired: the merge refuses any replacement that disagrees with
// what is stored, so without this the field is frozen behind a 200 OK. It is a sibling of
// `config`, never a value inside it, so nothing a document can carry (a null, an empty string)
// can be read as a request to reset, and no reset can be mistaken for a value. Malformed paths
// are a 400 here; well-formed ones the server will not act on come back in `discarded` with the
// reason. TenantService.resetConfigPaths re-checks everything, this is only the early answer.
const updateTenantSchema = z.object({
  config: z.record(z.string(), z.any()).optional(),
  reset: z.array(z.string().max(200).regex(CONFIG_RESET_PATH)).max(MAX_RESET_PATHS).optional(),
});

/** Whether a PATCH body carries a full config document rather than flat keys. */
function isFullConfigDocument(config: unknown): boolean {
  return (
    !!config && typeof config === 'object' && !Array.isArray(config) && 'configuration' in config
  );
}


// GET /v1/tenants?owner=name - List the tenants an account controls (public info only,
// the same fields GET /:username already exposes). Lets the hosting page show a "manage"
// view for an owner's blog and communities.
tenantRoutes.get('/', async (c) => {
  const owner = (c.req.query('owner') || '').toLowerCase().trim();
  if (!/^[a-z][a-z0-9.-]{2,15}$/.test(owner)) {
    return c.json({ error: 'owner query parameter is required' }, 400);
  }

  const tenants = await TenantService.getByOwner(owner);
  return c.json({
    tenants: tenants.map((tenant) => ({
      username: tenant.username,
      owner: tenant.owner,
      type: tenant.config?.configuration?.instanceConfiguration?.type || 'blog',
      subscriptionStatus: tenant.subscriptionStatus,
      subscriptionPlan: tenant.subscriptionPlan,
      subscriptionExpiresAt: tenant.subscriptionExpiresAt,
      customDomain: tenant.customDomain,
      customDomainVerified: tenant.customDomainVerified,
      blogUrl: TenantService.getBlogUrl(tenant),
    })),
  });
});

// GET /v1/tenants/:username - Get tenant info
tenantRoutes.get('/:username', async (c) => {
  const username = c.req.param('username');
  
  const tenant = await TenantService.getByUsername(username);
  
  if (!tenant) {
    return c.json({ error: 'Tenant not found' }, 404);
  }
  
  return c.json({
    username: tenant.username,
    owner: tenant.owner,
    subscriptionStatus: tenant.subscriptionStatus,
    subscriptionPlan: tenant.subscriptionPlan,
    subscriptionExpiresAt: tenant.subscriptionExpiresAt,
    customDomain: tenant.customDomain,
    customDomainVerified: tenant.customDomainVerified,
    blogUrl: TenantService.getBlogUrl(tenant),
    createdAt: tenant.createdAt,
  });
});

// GET /v1/tenants/:username/config - Get tenant config (for blog app)
tenantRoutes.get('/:username/config', async (c) => {
  const username = c.req.param('username');
  
  const tenant = await TenantService.getByUsername(username);
  
  if (!tenant) {
    return c.json({ error: 'Tenant not found' }, 404);
  }
  
  // Check subscription is active
  if (tenant.subscriptionStatus !== 'active') {
    return c.json({ error: 'Subscription inactive' }, 402);
  }
  
  return c.json(tenant.config);
});

// POST /v1/tenants - Create new tenant (requires payment)
// Validate a tenant-create request (shared by POST / and /subscribe). Enforces that the showcased
// and owner accounts exist; that a PERSONAL blog is controlled by its own account (owner === the
// username) so a direct API call cannot assign someone else as controller of a blog; and that a
// COMMUNITY has a real, separate owner account plus a valid, existing community id equal to the
// subdomain. Returns the resolved owner or a client error.
export async function resolveAndValidateTenant(
  body: any
): Promise<{ ok: true; owner: string } | { ok: false; status: 400; error: string }> {
  const username = body.username.toLowerCase();
  const owner = (body.owner || body.username).toLowerCase();
  // Derived from the subdomain being claimed, never from the caller-supplied
  // type. Trusting body.config.type let a caller omit it, take the personal
  // blog branch (which only requires owner === username) and capture a
  // community's subdomain with no ownership check at all. A community account
  // is a real Hive account, so the account existence check does not stop it.
  const isCommunity =
    COMMUNITY_NAME.test(username) || body.config?.type === 'community';

  if (isReservedTenantName(username)) {
    return { ok: false, status: 400, error: 'This blog name is reserved' };
  }
  if (!(await TenantService.verifyHiveAccount(username))) {
    return { ok: false, status: 400, error: 'Hive account not found' };
  }
  if (!(await TenantService.verifyHiveAccount(owner))) {
    return { ok: false, status: 400, error: 'Owner account not found' };
  }

  if (isCommunity) {
    const communityId = (body.config?.communityId || username).toLowerCase();
    if (!COMMUNITY_NAME.test(communityId)) {
      return { ok: false, status: 400, error: 'Community id must look like hive-NNNN' };
    }
    if (username !== communityId) {
      return { ok: false, status: 400, error: 'Subdomain must equal the community id' };
    }
    // A community account holds no user's keys, so it can never be the controller: require an
    // explicit, different owner or the instance would be unmanageable.
    if (!body.owner || owner === communityId) {
      return { ok: false, status: 400, error: 'A community instance requires a separate owner account' };
    }
    if (!(await TenantService.verifyCommunityControlledBy(communityId, owner))) {
      return {
        ok: false,
        status: 400,
        error: 'Community not found, or the owner account does not administer it',
      };
    }
  } else if (owner !== username) {
    // A personal blog is always controlled by its own account; reject an attempt to assign a
    // different owner, which would let a direct API call hijack management of someone's blog.
    return { ok: false, status: 400, error: 'A personal blog must be owned by its own account' };
  }

  return { ok: true, owner };
}

// Creation is unauthenticated by design (a personal blog's owner IS the requested
// account), so the same-owner refresh below is only as strong as this throttle:
// a tight per-IP budget keeps "loop the POST to rewrite someone's unpaid
// reservation" to a crawl while never blocking a human signing up.
const createLimit = rateLimit({ name: 'tenant-create', limit: 10, windowMs: 60_000 });

tenantRoutes.post(
  '/',
  createLimit,
  zValidator('json', createTenantSchema),
  // Use the same target reservation as paid /subscribe. Otherwise this unpaid create can insert
  // after the paid request's availability check but before its post-settlement tenant insert.
  (c, next) => withPaymentTargetLock(c, next, 'subscribe', c.req.valid('json').username),
  async (c) => {
    const body = c.req.valid('json');

    // Check if username already exists. An 'abandoned' row (an unpaid reservation the sweep
    // reclaimed) reads as available once it has cleared the re-registration quarantine — create()
    // revives it below. Within the quarantine — or while the payment listener isn't confirmed
    // caught up to head (so a pending on-chain payment for it may be unprocessed) — it is still
    // treated as taken so an in-flight payment for it isn't overwritten.
    //
    // A same-owner 'inactive' reservation is NOT taken: that is the customize step re-submitting
    // before any payment, and the latest submitted look must win (create() refreshes the stored
    // config). The owner comparison happens after validation below, which is what enforces the
    // ownership rules (a community's declared owner is checked on-chain; a personal blog's owner
    // is the account itself, which is the same trust model first creation has always had).
    const existing = await TenantService.getByUsername(body.username);
    const sameNameInactive = !!existing && existing.subscriptionStatus === 'inactive';
    if (
      existing &&
      !sameNameInactive &&
      !(isReregisterableAbandoned(existing) && (await TenantService.isListenerCaughtUp()))
    ) {
      return c.json({ error: 'Username already registered' }, 409);
    }

    // Validate accounts + community + ownership rules (shared with /subscribe).
    const validation = await resolveAndValidateTenant(body);
    if (!validation.ok) {
      return c.json({ error: validation.error }, validation.status);
    }
    const { owner } = validation;

    // An inactive reservation may only be refreshed by the owner it was reserved for.
    if (sameNameInactive && existing!.owner !== owner) {
      return c.json({ error: 'Username already registered' }, 409);
    }

    // Create tenant (inactive until payment). The served config file is NOT written here:
    // nginx serves any file that exists with no subscription check, so writing it now would
    // put an unpaid blog live forever. The file is generated only on activation (payment
    // listener / internal activate / subscribe). create() upserts, so it also revives an
    // 'abandoned' row and throws isConflict only if a LIVE tenant now holds the name (a race
    // the target lock makes near-impossible, but handled for safety).
    let tenant;
    try {
      tenant = await TenantService.create(body.username, owner, body.config);
    } catch (err: any) {
      if (err?.isConflict) {
        return c.json({ error: 'Username already registered' }, 409);
      }
      throw err;
    }

    const baseDomain = process.env.BASE_DOMAIN || 'blogs.ecency.com';
    const paymentAccount = PAYMENT_ACCOUNT;
    const monthlyPrice = hbd(MONTHLY_PRICE_HBD);

    void AuditService.log({
      tenantId: tenant.id,
      eventType: 'tenant.created',
      eventData: { username: body.username, owner },
      ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
      userAgent: c.req.header('user-agent'),
    });

    return c.json({
      tenant: {
        username: tenant.username,
        subscriptionStatus: tenant.subscriptionStatus,
        blogUrl: `https://${tenant.username}.${baseDomain}`,
      },
      paymentInstructions: {
        to: paymentAccount,
        amount: `${monthlyPrice} HBD`,
        memo: `blog:${tenant.username}`,
        note: 'Send this exact memo to activate your blog',
      },
    }, 201);
  }
);

// POST /v1/tenants/subscribe - Create tenant via x402 payment
// Validation runs before paywall so we don't settle payment for invalid requests
tenantRoutes.post('/subscribe',
  zValidator('json', createTenantSchema),
  // Hold the target reservation across validation, facilitator settlement, and the DB mutation.
  // A competing paid request is rejected here, before its signed transfer can be broadcast.
  (c, next) => withPaymentTargetLock(c, next, 'subscribe', c.req.valid('json').username),
  async (c, next) => {
    const body = c.req.valid('json');
    // An 'abandoned' row past the re-registration quarantine reads as available; the DB
    // transaction below revives it on settlement. Checked BEFORE the paywall so a payment is never
    // settled for a name that is still quarantined, or whose listener isn't confirmed caught up
    // (either of which would fail the upsert's guard and strand the settlement).
    const existing = await TenantService.getByUsername(body.username);
    // An unpaid reservation is not in the way of its own owner paying for it here.
    const ownReservation =
      existing?.subscriptionStatus === 'inactive' &&
      existing.owner === (body.owner || body.username).toLowerCase();
    if (
      existing &&
      !ownReservation &&
      !(isReregisterableAbandoned(existing) && (await TenantService.isListenerCaughtUp()))
    ) {
      return c.json({ error: 'Username already registered' }, 409);
    }
    // Same account + community + ownership validation as POST /, BEFORE the paywall so a payment is
    // never settled for a request the create route would reject (unverified owner, invalid community).
    const validation = await resolveAndValidateTenant(body);
    if (!validation.ok) {
      return c.json({ error: validation.error }, validation.status);
    }
    // Build the tenant config on the UNPAID side of the paywall: it may fetch a community
    // title over RPC, and once payment settles nothing but the DB transaction may stand
    // between settlement and the recorded claim (a crash inside a network wait would leave
    // a settled payment with no tenant/payment row).
    c.set('tenantConfig', await TenantService.buildConfig(body.username, body.config, validation.owner));
    await next();
  },
  subscriptionPaywall,
  async (c) => {
    const body = c.req.valid('json');
    const payer = c.get('payer');
    const txId = c.get('txId');

    if (!payer || typeof payer !== 'string' || !txId || typeof txId !== 'string') {
      return c.json({ error: 'Missing or invalid payer/txId from payment settlement' }, 502);
    }

    // Resolve owner (defaults to the showcased account for a self-serve personal blog).
    const owner = (body.owner || body.username).toLowerCase();

    // Prebuilt on the unpaid side of the paywall (see the validation middleware above); no
    // network I/O should run between payment settlement and the DB transaction. The inline
    // rebuild is a defensive fallback only: payment HAS settled here, so recording it late
    // beats refusing to record it at all.
    const tenantConfig =
      c.get('tenantConfig') ?? (await TenantService.buildConfig(body.username, body.config, owner));
    // The x402 paywall settles the payment (money has moved) and provides payer + txId, but
    // not a block number. Payment MUST still be recorded and the blog activated; refusing on
    // a missing block would take money and grant nothing. block_num 0 is informational only
    // (dedup is on trx_id), matching the card/internal-activate path.
    const blockNumRaw = c.get('blockNum');
    const blockNum = Number.isInteger(blockNumRaw) && blockNumRaw > 0 ? blockNumRaw : 0;

    // All mutations inside a DB transaction to prevent orphan tenants
    const result = await db.transaction(async (client) => {
      // Create tenant — the upsert handles a concurrent-create race and revives a row the sweep
      // marked 'abandoned' AND past the re-registration quarantine. Unlike the create/claim-blog
      // upserts, this one deliberately does NOT re-check the listener caught-up watermark: this
      // runs AFTER the paywall has settled the payment, and the pre-paywall availability check
      // already verified the watermark (a fresh watermark there means the name had no pending
      // on-chain payment at settle time). Re-checking a watermark that can flip stale during
      // settlement would turn a listener blip into a paid-but-unrecorded order. The quarantine
      // guard, which only moves forward, is stable across the settlement and is kept.
      // The settings come from this request, never from the reservation: anyone can make one for
      // any account, so what it holds is not known to be the owner's choice.
      const tenantRow = await client.query(
        `INSERT INTO tenants (username, owner, config, subscription_status, subscription_plan)
         VALUES ($1, $2, $3, 'inactive', 'standard')
         ON CONFLICT (username) DO UPDATE
           SET owner = EXCLUDED.owner,
               config = EXCLUDED.config,
               subscription_plan = 'standard',
               subscription_status = 'inactive',
               created_at = NOW(),
               updated_at = NOW()
           WHERE (tenants.subscription_status = 'abandoned'
                    AND (tenants.updated_at < NOW() - ($4 * INTERVAL '1 hour')
                         OR tenants.owner = EXCLUDED.owner))
              OR (tenants.subscription_status = 'inactive' AND tenants.owner = EXCLUDED.owner)
         RETURNING *`,
        [body.username.toLowerCase(), owner, JSON.stringify(tenantConfig), ABANDONED_REREGISTER_QUARANTINE_HOURS]
      );
      // The payment settled while the blog was activated by something else (another payment, the
      // free Pro claim, a card), none of which wait for this request. The money has moved, so it
      // buys its owner one more month instead of a refusal; the blog itself is left as it is.
      const running =
        tenantRow.rowCount === 0
          ? (
              await client.query(`SELECT * FROM tenants WHERE username = $1 AND owner = $2 FOR UPDATE`, [
                body.username.toLowerCase(),
                owner,
              ])
            ).rows[0]
          : undefined;
      if (tenantRow.rowCount === 0 && !running) {
        throw Object.assign(new Error('Username already registered'), { isConflict: true });
      }
      const tenantId = (running ?? tenantRow.rows[0]).id;

      // On the custom-domain plan the amount buys time at that plan's price, as on every rail.
      const onDomainPlan = running?.subscription_plan === 'pro';

      // Claim payment — if already claimed, rollback (duplicate)
      const paymentResult = await client.query(
        `INSERT INTO payments (id, tenant_id, trx_id, block_num, from_account, amount, currency, memo, status, months_credited, processed_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'HBD', $6, 'processed', $7, NOW())
         ON CONFLICT (trx_id) DO NOTHING`,
        [
          tenantId,
          txId,
          blockNum,
          payer,
          MONTHLY_PRICE_HBD,
          `x402:subscribe:${body.username}`,
          onDomainPlan ? 0 : 1,
        ]
      );

      if (paymentResult.rowCount === 0) {
        throw Object.assign(new Error('Payment already processed'), { isDuplicate: true });
      }

      if (running) {
        const extended = await client.query(
          `UPDATE tenants
           SET subscription_status = ${ACTIVATED_STATUS_SQL},
               subscription_started_at = COALESCE(subscription_started_at, NOW()),
               subscription_expires_at = GREATEST(COALESCE(subscription_expires_at, NOW()), NOW())
                 + ($2 * INTERVAL '1 month') + ($3 * INTERVAL '1 millisecond'),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            tenantId,
            onDomainPlan ? 0 : 1,
            onDomainPlan ? hbdAsTimeMs(MONTHLY_PRICE_HBD, CUSTOM_DOMAIN_MONTHLY_PRICE_HBD) : 0,
          ]
        );
        return extended.rows[0];
      }

      // Activate subscription (use SQL INTERVAL for correct month arithmetic)
      const activatedRow = await client.query(
        `UPDATE tenants
         SET subscription_status = ${ACTIVATED_STATUS_SQL},
             subscription_started_at = NOW(),
             subscription_expires_at = NOW() + INTERVAL '1 month',
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [tenantId]
      );

      return activatedRow.rows[0];
    }).catch((err) => {
      if (err.isDuplicate) return null;
      if (err.isConflict) return 'conflict';
      throw err;
    });

    if (result === 'conflict') {
      return c.json({ error: 'Username already registered' }, 409);
    }

    if (!result) {
      return c.json({ error: 'Payment already processed' }, 409);
    }

    // Generate config outside the transaction (non-critical), from the row as it stands by then
    const activatedTenant = mapTenantFromDb(result);
    try {
      await ConfigService.publishConfigFile(body.username);
    } catch (err) {
      console.error(`Failed to generate config for ${body.username}:`, err);
    }

    void AuditService.log({
      tenantId: activatedTenant.id,
      eventType: 'tenant.subscribed',
      eventData: { username: body.username, payer, txId },
      ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
      userAgent: c.req.header('user-agent'),
    });

    return c.json({
      tenant: {
        username: activatedTenant.username,
        subscriptionStatus: activatedTenant.subscriptionStatus,
        subscriptionExpiresAt: activatedTenant.subscriptionExpiresAt,
        blogUrl: TenantService.getBlogUrl(activatedTenant),
      },
      payment: { payer, txId },
    }, 201);
  }
);

// POST /v1/tenants/:username/upgrade - Upgrade to Pro via x402 payment
// Validation runs before paywall so we don't settle payment for invalid requests
tenantRoutes.post('/:username/upgrade',
  authMiddleware,
  // See /subscribe: serialize eligibility + settlement + mutation for this tenant so two
  // concurrent upgrade requests cannot both pay before one observes the other's Pro update.
  (c, next) => withPaymentTargetLock(c, next, 'upgrade', c.req.param('username')!),
  async (c, next) => {
    const username = c.req.param('username')!;
    const authUser = c.get('user');
    const tenant = await TenantService.getByUsername(username);
    if (!tenant) {
      return c.json({ error: 'Tenant not found' }, 404);
    }
    // Only the controlling owner may pin a Pro plan onto the tenant, not any wallet that can pay.
    if (authUser.username !== tenant.owner) {
      return c.json({ error: 'Unauthorized' }, 403);
    }
    if (tenant.subscriptionStatus !== 'active') {
      return c.json({ error: 'Subscription must be active to upgrade' }, 400);
    }
    if (tenant.subscriptionPlan === 'pro') {
      return c.json({ error: 'Already on Pro plan' }, 409);
    }
    // The price is the premium for the months left on the running term, the same amount an HBD
    // upgrade pays; the paywall below asks for exactly this.
    const premium = customDomainUpgradeHbd(tenant.subscriptionExpiresAt ?? null, new Date());
    if (!(premium > 0)) {
      return c.json({ error: 'No remaining term to upgrade' }, 400);
    }
    c.set('upgradePremium', premium);
    await next();
  },
  proUpgradePaywall,
  async (c) => {
    const username = c.req.param('username')!;
    const payer = c.get('payer');
    const txId = c.get('txId');

    if (!payer || typeof payer !== 'string' || !txId || typeof txId !== 'string') {
      return c.json({ error: 'Missing or invalid payer/txId from payment settlement' }, 502);
    }

    // See /subscribe: x402 settlement provides no block number; record with 0 rather than
    // 502-ing after the money has already moved.
    const blockNumRaw = c.get('blockNum');
    const blockNum = Number.isInteger(blockNumRaw) && blockNumRaw > 0 ? blockNumRaw : 0;

    // Payment claim + upgrade inside a DB transaction with row lock; the premium is priced again
    // against the locked row (see applyX402Upgrade). A payment that can no longer upgrade is kept
    // as time and still answers 200: the response's subscriptionPlan says which happened.
    const result = await db.transaction((client) =>
      applyX402Upgrade(
        client,
        { username, txId, blockNum, payer, paid: c.get('upgradePremium') },
        new Date()
      )
    ).catch((err) => {
      if (err.isDuplicate) return 'duplicate';
      if (err.isNotFound) return 'not_found';
      if (err.isInactive) return 'inactive';
      if (err.isAlreadyPro) return 'already_pro';
      throw err;
    });

    if (result === 'not_found') {
      return c.json({ error: 'Tenant not found' }, 404);
    }
    if (result === 'inactive') {
      return c.json({ error: 'Subscription must be active to upgrade' }, 400);
    }
    if (result === 'already_pro') {
      return c.json({ error: 'Already on Pro plan' }, 409);
    }
    if (result === 'duplicate') {
      return c.json({ error: 'Payment already processed' }, 409);
    }

    if (!result || !result.row) {
      return c.json({ error: 'Payment already processed' }, 409);
    }

    const upgradedTenant = mapTenantFromDb(result.row);

    void AuditService.log({
      tenantId: upgradedTenant.id,
      eventType: 'tenant.upgraded',
      eventData: {
        username,
        plan: upgradedTenant.subscriptionPlan,
        payer,
        txId,
        ...(result.keptAsTime ? { keptAsStandardTime: true } : {}),
      },
      ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
      userAgent: c.req.header('user-agent'),
    });

    return c.json({
      tenant: {
        username: upgradedTenant.username,
        subscriptionPlan: upgradedTenant.subscriptionPlan,
        blogUrl: TenantService.getBlogUrl(upgradedTenant),
      },
      payment: { payer, txId },
    });
  }
);

// PATCH /v1/tenants/:username - Update tenant config (requires auth)
tenantRoutes.patch('/:username', authMiddleware, zValidator('json', updateTenantSchema), async (c) => {
  const username = c.req.param('username');
  const body = c.req.valid('json');
  const authUser = c.get('user');

  const tenant = await TenantService.getByUsername(username);
  if (!tenant) {
    return c.json({ error: 'Tenant not found' }, 404);
  }

  // Authorize the controlling owner, not the showcased account (a community's keys are held
  // by no one). For a personal blog owner === username, so this stays equivalent.
  if (authUser.username !== tenant.owner) {
    return c.json({ error: 'Unauthorized' }, 403);
  }

  // One that is already larger may be made smaller; the stored result is checked on saving.
  const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
  const size = sizeOf(body.config);
  if (size > MAX_CONFIG_BYTES && size > sizeOf(tenant.config)) {
    return c.json({ error: 'Configuration document too large' }, 413);
  }

  // Validate against the schema for the document this actually is, and answer 400 with the
  // reason. A body that cannot be understood must never report a successful save.
  const isFullDoc = isFullConfigDocument(body.config);
  const resetPaths = body.reset ?? [];
  // A reset only clears a stored value so the SAME save can write the replacement, so it means
  // nothing without the document that carries it. Refusing here also means a bare `{ reset: [...] }`
  // body can never remove anything: the caller has to send the config it expects to be stored.
  if (resetPaths.length > 0 && !isFullDoc) {
    return c.json(
      { error: 'Resetting a configuration value requires the full configuration document' },
      400
    );
  }
  let configUpdate: any = body.config;
  if (body.config) {
    const parsed = isFullDoc
      ? fullConfigDocSchema.safeParse(body.config)
      : flatConfigUpdateSchema.safeParse(body.config);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid configuration',
          issues: parsed.error.issues.map((issue) => ({
            path: ['config', ...issue.path].join('.'),
            message: issue.message,
          })),
        },
        400
      );
    }
    configUpdate = parsed.data;
  }

  // Full document (Configuration Editor) deep-merges into the stored config with identity
  // fields pinned server-side; flat keys are normalized first, then merge the same way.
  // `discarded` lists what the server refused to store (pinned identity fields, filters the
  // instance type cannot serve, shape mismatches) so the editor can say so.
  const { tenant: updatedTenant, discarded, reset } = isFullDoc
    ? await TenantService.applyConfigDocument(username, configUpdate, resetPaths)
    : {
        tenant: await TenantService.updateConfig(username, configUpdate),
        discarded: [],
        reset: [] as string[],
      };

  // Publish only for a tenant that is entitled to be served. POST deliberately
  // does not write the file for the same reason: nginx serves any file that
  // exists with no subscription check, so publishing here would put a blog that
  // has never been paid for live until the next sweep removes it. The config
  // itself is always persisted, so the edit is not lost.
  // Published BY NAME rather than from the row this request just wrote. The
  // served file now has more than one writer: the Hivesigner reconcile can
  // commit a client id for this tenant and publish it while this save is in
  // flight, and whichever of the two writes its own snapshot last would put the
  // other's change back on disk while the database kept both. publishConfigFile
  // re-reads inside the same per-tenant lock, so the file always ends up
  // carrying the newest committed config no matter which order they land in.
  const published = isPublishableTenant(updatedTenant);
  if (published) {
    await ConfigService.publishConfigFile(username);
  }
  
  void AuditService.log({
    tenantId: updatedTenant.id,
    eventType: 'tenant.config_updated',
    // A reset is the one save that can drop a stored value, so record which ones it dropped.
    eventData: reset.length > 0 ? { username, reset } : { username },
    ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
    userAgent: c.req.header('user-agent'),
  });

  return c.json({
    username: updatedTenant.username,
    config: updatedTenant.config,
    // Tells the editor whether the change is live or only stored, so a saved
    // edit that the visitor cannot see yet is explainable.
    published,
    // Values the server did not store, with the reason for each. Empty on an ordinary save.
    // A requested reset the server would not perform is reported here too.
    discarded,
    // Paths whose stored value was cleared so this save could replace it. A requested path
    // that is absent from both this and `discarded` needed no reset: the save applied it
    // normally, so the client never has to guess which of the three happened.
    reset,
    message: published
      ? discarded.length > 0
        ? 'Configuration updated. Some values were not applied.'
        : 'Configuration updated'
      : 'Configuration saved. It goes live once the subscription is active.',
  });
});

// GET /v1/tenants/:username/status - Quick status check
tenantRoutes.get('/:username/status', async (c) => {
  const username = c.req.param('username');
  
  const tenant = await TenantService.getByUsername(username);
  
  if (!tenant) {
    return c.json({ 
      exists: false,
      subscriptionStatus: 'none',
    });
  }
  
  const now = new Date();
  const expiresAt = tenant.subscriptionExpiresAt ? new Date(tenant.subscriptionExpiresAt) : null;
  const daysRemaining = expiresAt ? Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : null;

  // Whether custom domains still work, and until when if the subscription has lapsed. Without
  // this the owner's only signal is an attach or verify call failing.
  const capability = customDomainCapability(tenant, now);

  return c.json({
    exists: true,
    subscriptionStatus: tenant.subscriptionStatus,
    subscriptionPlan: tenant.subscriptionPlan,
    daysRemaining,
    customDomain: tenant.customDomain,
    customDomainVerified: tenant.customDomainVerified,
    customDomainCapability: capability.state,
    customDomainGraceEndsAt: capability.graceEndsAt,
    blogUrl: TenantService.getBlogUrl(tenant),
  });
});

// DELETE /v1/tenants/:username - Delete tenant (requires auth)
tenantRoutes.delete('/:username', authMiddleware, async (c) => {
  const username = c.req.param('username')!;
  const authUser = c.get('user');

  // Capture tenant before deletion (for the owner check and the audit trail)
  const tenant = await TenantService.getByUsername(username);
  if (!tenant) {
    return c.json({ error: 'Tenant not found' }, 404);
  }

  // Authorize the controlling owner, not the showcased account.
  if (authUser.username !== tenant.owner) {
    return c.json({ error: 'Unauthorized' }, 403);
  }

  await TenantService.delete(username);
  await ConfigService.deleteConfigFile(username);

  void AuditService.log({
    tenantId: tenant.id,
    eventType: 'tenant.deleted',
    eventData: { username },
    ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
    userAgent: c.req.header('user-agent'),
  });

  return c.json({ message: 'Tenant deleted' });
});

export default tenantRoutes;
