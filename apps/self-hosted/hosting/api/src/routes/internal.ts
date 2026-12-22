/**
 * Internal (service-to-service) routes. NOT public — mounted at /v1/internal and every
 * handler is guarded by the shared HOSTING_INTERNAL_SECRET. Kept separate from the public
 * /v1/payments routes so an internal endpoint can never inherit public middleware or be
 * confused with a customer-facing path.
 */

import { Hono, type Context } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { db } from '../db/client';
import {
  TenantService,
  DomainInUseError,
  ABANDONED_REREGISTER_QUARANTINE_HOURS,
  CAUGHT_UP_SQL,
} from '../services/tenant-service';
import { DomainService } from '../services/domain-service';
import { customDomainCapability, type CapabilityState } from '../services/subscription';
import { ConfigService } from '../services/config-service';
import { reconcileHivesignerClientIds } from '../services/hivesigner-registry';
import { AuditService, parseClientIp } from '../services/audit-service';
import { mapTenantFromDb, type Tenant } from '../types';
import { addVerifiedDomainOrigin } from '../utils/cors-domains';
import { ACCENT_HEX_PATTERN, FONT_PRESET_KEYS } from '../appearance';
import { STYLE_TEMPLATES } from '../style-templates';
import { ACTIVATED_STATUS_SQL } from '../utils/subscription-status-sql';
import { isReservedTenantName } from '../utils/reserved-tenant-names';
import * as Pricing from '../pricing';

export const internalRoutes = new Hono();

const baseDomain = process.env.BASE_DOMAIN || 'blogs.ecency.com';

// Hive-username shape, matching the check used by /activate.
const USERNAME_RE = /^[a-z][a-z0-9.-]{2,15}$/;
// Same domain shape the public /v1/domains route enforces (zod regex, case-insensitive).
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

// Every internal endpoint records its outcome here. These are service-to-service calls with no
// user session, so without a trail the tenants row is the only trace and it cannot say what asked
// for the change: a card-paid activation and a free Pro claim leave an identical `active` row, and
// a denied one leaves nothing at all. Fire-and-forget, exactly like the public routes -- a failed
// audit insert is logged by AuditService and never fails the operation it describes.
function auditInternal(
  c: Context,
  tenantId: string | null | undefined,
  eventType: string,
  eventData: Record<string, unknown>
): void {
  void AuditService.log({
    tenantId: tenantId ?? null,
    eventType,
    eventData,
    ipAddress: parseClientIp(c.req.header('x-forwarded-for')),
    userAgent: c.req.header('user-agent'),
  });
}

/**
 * These routes activate subscriptions, attach custom domains and grant free Pro
 * terms, and the shared secret is the only thing in front of them. JWT_SECRET is
 * already floored at 32 characters; this one had no requirement at all, so a
 * short operator-chosen value was accepted.
 */
export const MIN_INTERNAL_SECRET_LENGTH = 32;

/** The configured secret, or null when it is absent or too weak to accept. */
export function internalSecret(name = 'HOSTING_INTERNAL_SECRET'): string | null {
  const secret = process.env[name] || '';
  return secret.length >= MIN_INTERNAL_SECRET_LENGTH ? secret : null;
}

// Constant-time check of the shared service-to-service secret (ePoints -> hosting).
// Fails CLOSED when the secret is unset OR too short, so neither a missing value nor a
// weak one can activate blogs. Rejecting the call rather than refusing to boot keeps an
// otherwise healthy deploy serving the rest of its routes; the startup log distinguishes
// "not configured" from "configured too weakly", which look identical from outside.
export function internalSecretOk(provided: string | undefined, name?: string): boolean {
  const secret = Buffer.from(internalSecret(name) ?? '');
  const given = Buffer.from(provided || '');
  // Compared on BYTE length, not string length: timingSafeEqual throws on a
  // mismatch, and two strings of equal length can encode to different byte
  // counts, which would turn a rejected secret into a 500.
  if (secret.length === 0 || given.length !== secret.length) return false;
  return timingSafeEqual(given, secret);
}

// POST /v1/internal/activate - service-to-service activation (NOT public).
// Called by ePoints' fulfillment after a paid card order settles (ePoints is the single
// Stripe brain; hosting never sees card data or Stripe keys). Guarded by a shared secret.
// Idempotent + atomic: dedup on the order id so a fulfillment retry can never double-extend,
// and the payment record + activation commit together so a crash can't leave a paid tenant
// uncredited. Returns 200 on success or benign replay; 404 (permanent) if the tenant is gone
// so ePoints FAILs the order; 5xx (transient) so ePoints leaves it VERIFIED and retries.
internalRoutes.post('/activate', async (c) => {
  if (!internalSecretOk(c.req.header('x-internal-secret'))) {
    return c.json({ error: 'forbidden' }, 403);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_body' }, 400);
  }

  const username = String(body?.username || '').toLowerCase();
  // Strict: reject a missing/garbage/out-of-range term rather than silently granting 1 month.
  const monthsRaw = parseInt(body?.months, 10);
  const months = Number.isInteger(monthsRaw) ? monthsRaw : 0;
  const orderId = String(body?.order_id || '').trim();
  const amountUsd = typeof body?.amount_usd === 'number' ? body.amount_usd : 0;
  // Optional tier: 'pro' upgrades the tenant to the Pro plan (custom domains). For anything else
  // Pricing.renewalPlan decides: a Pro tenant stays Pro while it has a domain or time left (#2137).
  const plan = body?.plan === 'pro' ? 'pro' : 'standard';
  // The paying account. `null` ONLY when the field is omitted (the HBD rail has no owner-identity
  // payer, so no check). A PRESENT payer, including an empty string, is enforced below: it must own
  // the tenant, so a card caller cannot skip the ownership boundary by sending an empty value.
  const payer = typeof body?.payer === 'string' ? body.payer.trim().toLowerCase() : null;

  if (!/^[a-z][a-z0-9.-]{2,15}$/.test(username) || months < 1 || months > 24 || !orderId) {
    return c.json({ error: 'invalid_request' }, 400);
  }

  try {
    const result = await db.transaction<{ status: 200 | 403 | 404 | 409; tenantId?: string; duplicate?: boolean; expiresAt?: Date; plan?: string; keptAsStandard?: boolean }>(
      async (client) => {
        // Lock the tenant row (serializes retries) and confirm it still exists.
        const t = await client.query(
          `SELECT id, owner, subscription_started_at, subscription_expires_at, subscription_plan,
                  custom_domain
             FROM tenants WHERE username = $1 FOR UPDATE`,
          [username]
        );
        if (t.rowCount === 0) {
          return { status: 404 };
        }
        const tenant = t.rows[0];

        // Payer authorization: a present paying account must be this tenant's owner. A card order
        // activates a tenant different from the payer only for a community the payer owns; anything
        // else (including an empty payer) is refused. Omitted payer (null) means no check.
        if (payer !== null && payer !== tenant.owner) {
          return { status: 403, tenantId: tenant.id };
        }

        // A custom-domain order on a standard blog with time left first pays the premium for the
        // months already paid at the standard rate, the same rule as an HBD payment
        // (creditCustomDomainPayment; card prices equal the HBD prices). A fixed-price order that
        // cannot cover it is kept as standard months and the plan is left alone, so the response
        // reports 'standard' and the caller flags the order for review.
        // Plan-aware renewal (#2137): a standard order for a blog on the custom-domain plan is priced
        // at the custom-domain rate while it has a domain or time left; with neither it renews the
        // blog as standard (see Pricing.renewalPlan).
        const renewsOn = Pricing.renewalPlan(
          {
            plan: tenant.subscription_plan,
            customDomain: tenant.custom_domain ?? null,
            expiresAt: tenant.subscription_expires_at ? new Date(tenant.subscription_expires_at) : null,
          },
          plan === 'pro',
          new Date()
        );
        const downgrade = renewsOn === 'standard' && tenant.subscription_plan === 'pro';
        const credit =
          renewsOn === 'pro'
            ? Pricing.creditCustomDomainPayment(
                // A caller that sends no amount paid the product's list price.
                amountUsd > 0
                  ? amountUsd
                  : months * (plan === 'pro' ? Pricing.CUSTOM_DOMAIN_MONTHLY_PRICE_HBD : Pricing.MONTHLY_PRICE_HBD),
                months,
                {
                  plan: tenant.subscription_plan,
                  expiresAt: tenant.subscription_expires_at ? new Date(tenant.subscription_expires_at) : null,
                },
                new Date()
              )
            : { pro: false, months, timeMs: undefined as number | undefined, extraMs: undefined as number | undefined };
        const creditedMonths = credit.months;

        // Idempotent Pro upgrade for THIS tenant; a standard order moves a Pro tenant back to
        // standard only when it has no custom domain and no time left (#2137). Only ever invoked for an order this tenant owns --
        // gated by the claim / ownership checks below, so a colliding order id can't grant Pro.
        // `upgrade` is the decision recorded with the order (its memo), so a replay repeats it
        // rather than re-deciding against a term the first pass already extended.
        const applyPlan = async (upgrade: boolean, toStandard = false): Promise<string> => {
          if (toStandard && tenant.subscription_plan === 'pro') {
            await client.query(
              `UPDATE tenants SET subscription_plan = 'standard', updated_at = NOW() WHERE id = $1`,
              [tenant.id]
            );
            return 'standard';
          }
          if (upgrade && tenant.subscription_plan !== 'pro') {
            await client.query(
              `UPDATE tenants SET subscription_plan = 'pro', updated_at = NOW() WHERE id = $1`,
              [tenant.id]
            );
            return 'pro';
          }
          return tenant.subscription_plan;
        };

        // Claim the order id.
        const claim = await client.query(
          `INSERT INTO payments
             (tenant_id, trx_id, block_num, from_account, amount, currency, memo, status, months_credited)
           VALUES ($1, $2, 0, 'stripe', $3, 'USD', $4, 'processed', $5)
           ON CONFLICT (trx_id) DO NOTHING
           RETURNING id`,
          [tenant.id, orderId, amountUsd, `blog:${username}:${creditedMonths}${credit.pro ? ':domain' : plan === 'pro' ? ':standard' : ''}`, creditedMonths]
        );
        if (claim.rowCount === 0) {
          // Replay: the order id already exists. It must belong to THIS tenant; otherwise it is a
          // collision/misroute and we must not mutate this tenant for an order that isn't theirs.
          const owner = await client.query(
            `SELECT tenant_id, memo FROM payments WHERE trx_id = $1`,
            [orderId]
          );
          if (owner.rows[0]?.tenant_id !== tenant.id) {
            return { status: 409, tenantId: tenant.id };
          }
          // Genuine replay of this tenant's order: re-apply the upgrade idempotently (self-heal
          // after a staggered deploy) without re-extending the term.
          const recordedUpgrade = plan === 'pro' && String(owner.rows[0]?.memo ?? '').endsWith(':domain');
          // Only an order recorded with the explicit ':standard' marker was kept as standard on
          // purpose; older rows carry no suffix even when they did upgrade.
          const recordedKept = plan === 'pro' && String(owner.rows[0]?.memo ?? '').endsWith(':standard');
          const appliedPlan = await applyPlan(recordedUpgrade);
          return {
            status: 200,
            tenantId: tenant.id,
            duplicate: true,
            plan: appliedPlan,
            ...(recordedKept && appliedPlan !== 'pro' ? { keptAsStandard: true } : {}),
          };
        }

        const effectivePlan = await applyPlan(credit.pro, downgrade);

        // Extend from the later of now / current expiry (same rule as activateSubscription).
        const now = new Date();
        const currentExpiry = tenant.subscription_expires_at
          ? new Date(tenant.subscription_expires_at)
          : now;
        const base = currentExpiry > now ? currentExpiry : now;
        const newExpiry = new Date(base);
        if (credit.timeMs !== undefined) {
          // Kept as standard: the exact time the order's amount buys at the standard rate.
          newExpiry.setTime(base.getTime() + credit.timeMs);
        } else {
          newExpiry.setMonth(newExpiry.getMonth() + creditedMonths);
          // What is left after the premium and the whole months, as time at the custom-domain rate.
          newExpiry.setTime(newExpiry.getTime() + (credit.extraMs ?? 0));
        }
        const startedAt = tenant.subscription_started_at || now;

        await client.query(
          `UPDATE tenants
             SET subscription_status = ${ACTIVATED_STATUS_SQL},
                 subscription_started_at = $2,
                 subscription_expires_at = $3,
                 updated_at = NOW()
           WHERE id = $1`,
          [tenant.id, startedAt, newExpiry]
        );
        await client.query(
          `UPDATE payments SET processed_at = NOW(), subscription_extended_to = $2 WHERE trx_id = $1`,
          [orderId, newExpiry]
        );
        return {
          status: 200,
          tenantId: tenant.id,
          expiresAt: newExpiry,
          plan: effectivePlan,
          ...(plan === 'pro' && !credit.pro ? { keptAsStandard: true } : {}),
        };
      }
    );

    if (result.status === 403) {
      // The paying account does not own this tenant: terminal for the caller. Distinguished from the
      // secret-misconfig 403 (returned at the top, before any processing) by this error body, which
      // the caller matches to treat ownership denial as terminal.
      auditInternal(c, result.tenantId, 'tenant.activation_denied', {
        username,
        payer,
        orderId,
        reason: 'payer_not_owner',
      });
      return c.json({ error: 'payer_not_owner' }, 403);
    }
    if (result.status === 404) {
      auditInternal(c, null, 'tenant.activation_denied', {
        username,
        payer,
        orderId,
        reason: 'tenant_not_found',
      });
      return c.json({ error: 'tenant_not_found' }, 404);
    }
    if (result.status === 409) {
      // The order id is already recorded against a DIFFERENT tenant -- a collision/misroute.
      // Surface it (the caller treats non-200/404 as retryable + alerts) rather than mutate.
      auditInternal(c, result.tenantId, 'tenant.activation_denied', {
        username,
        payer,
        orderId,
        reason: 'order_tenant_mismatch',
      });
      return c.json({ error: 'order_tenant_mismatch' }, 409);
    }

    // Do not acknowledge a new fulfillment until the paid tenant is actually being served. An
    // active duplicate also retries config publication (the first response may have failed here),
    // while an expired/suspended duplicate is already-processed history and remains idempotently
    // acknowledgeable without reactivating or extending it.
    let tenant: Tenant | null = null;
    let publishError: Error | null = null;
    // Tri-state, not a boolean: an expired/suspended replay deliberately does not attempt
    // publication, and "not attempted" must not be recorded as "published".
    let publication: 'published' | 'skipped' | 'failed' = 'failed';
    try {
      tenant = await TenantService.getByUsername(username);
      if (!tenant) {
        throw new Error(`Activated tenant ${username} is not available for config generation`);
      }
      if (tenant.subscriptionStatus === 'active') {
        await ConfigService.generateConfigFile(tenant);
        publication = 'published';
      } else if (!result.duplicate && tenant.subscriptionStatus !== 'suspended') {
        throw new Error(`Activated tenant ${username} is not active for config generation`);
      } else {
        // A duplicate is history; a suspended tenant keeps its suspension
        // while the payment is credited. Neither is published, and both are
        // acknowledged: the payment is recorded.
        publication = 'skipped';
      }
    } catch (e) {
      publishError = e as Error;
      publication = 'failed';
    }

    // The activation transaction is COMMITTED by this point -- the tenant is active and the order
    // is recorded -- so the event is written whatever publication did, carrying the outcome rather
    // than being skipped. Skipping it would leave an active, paid tenant with no event at all once
    // the caller stops retrying, and a later successful retry would log `duplicate: true` at the
    // retry's timestamp, describing the retry instead of the mutation that actually happened.
    auditInternal(c, result.tenantId ?? tenant?.id, 'tenant.activated', {
      username,
      payer,
      orderId,
      months,
      amountUsd,
      plan: result.plan,
      requestedPlan: plan,
      duplicate: !!result.duplicate,
      // An expired/suspended duplicate is acknowledged without being reactivated, so the event
      // carries the tenant's real status: 'active' means a blog is being served, anything else
      // means this was a replay acknowledgment that changed nothing. Null when the reload itself
      // failed, which is what `publication: 'failed'` then explains.
      tenantStatus: tenant?.subscriptionStatus ?? null,
      publication,
      ...(publishError ? { publishError: publishError.message } : {}),
      rail: 'card',
    });

    // Unchanged behaviour: publication failure is still a retryable 500 for the caller.
    if (publishError) {
      throw publishError;
    }

    // Echo the tenant's ACTUAL plan so the caller (ePoints) can confirm the Pro tier was honored.
    // Truthful on replays too (the upgrade is idempotent); an older service that ignores `plan`
    // omits this field, which the caller treats as a mismatch and retries.
    return c.json(
      {
        activated: true,
        duplicate: !!result.duplicate,
        expiresAt: result.expiresAt,
        plan: result.plan,
        // A custom-domain order that could not cover the premium for the months already paid was
        // credited as standard months on purpose: delivered, not a service that ignored the plan.
        ...(result.keptAsStandard ? { keptAsStandard: true } : {}),
      },
      200
    );
  } catch (e) {
    console.error('[internal/activate] error:', (e as Error).message);
    return c.json({ error: 'activation_failed' }, 500);
  }
});

/**
 * 402 body shared by both internal domain endpoints. 'none' means the plan never included
 * custom domains; anything else means the subscription is not currently paying for them, which
 * the caller can turn into a renewal prompt rather than an upgrade one.
 */
function capabilityRefusal(state: CapabilityState) {
  return {
    error: state === 'none' ? 'custom_domain_requires_pro' : 'subscription_not_active',
    customDomainCapability: state,
  };
}

// POST /v1/internal/domain - attach a custom domain to a tenant (service-to-service).
// The web proxy has already verified the caller owns `username` (HiveSigner token); the shared
// secret protects the endpoint. Mirrors the public /v1/domains shape but keyed by body username
// instead of a user JWT. Custom domains are a Pro-plan (custom-domain add-on) capability.
internalRoutes.post('/domain', async (c) => {
  if (!internalSecretOk(c.req.header('x-internal-secret'))) {
    return c.json({ error: 'forbidden' }, 403);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_body' }, 400);
  }

  const username = String(body?.username || '').toLowerCase();
  const domain = String(body?.domain || '').toLowerCase().trim();

  if (!USERNAME_RE.test(username) || domain.length < 4 || domain.length > 255 || !DOMAIN_RE.test(domain)) {
    return c.json({ error: 'invalid_request' }, 400);
  }

  const tenant = await TenantService.getByUsername(username);
  if (!tenant) {
    return c.json({ error: 'tenant_not_found' }, 404);
  }
  // Custom domains require the Pro plan (internal value stays 'pro'; user-facing = Custom domain)
  // AND a subscription that is paid for. Expiry never clears the plan, so the plan check alone
  // let a lapsed tenant keep attaching domains on this rail too. A tenant inside the grace window
  // after expiry is still allowed.
  const capability = customDomainCapability(tenant);
  if (!capability.allowed) {
    return c.json(capabilityRefusal(capability.state), 402);
  }

  // Refuse a domain another tenant already holds, verified or not: the column is
  // UNIQUE either way, so an unverified reservation still blocks everyone else.
  // A claim its holder never verified gives way to the blog the record points at.
  if (
    (await TenantService.isDomainClaimed(domain, username)) &&
    !(await DomainService.releaseUnprovenClaim(domain, username))
  ) {
    return c.json({ error: 'domain_in_use' }, 409);
  }

  // Claim and verification record in one transaction, the same call the public rail makes.
  let attached: Awaited<ReturnType<typeof DomainService.attachDomain>>;
  try {
    attached = await DomainService.attachDomain(username, domain);
  } catch (error) {
    if (error instanceof DomainInUseError) {
      return c.json({ error: 'domain_in_use' }, 409);
    }
    throw error;
  }
  // A null verification means the attach matched the domain already stored, so this was a repeat
  // submit of a live domain and nothing was reset.
  if (!attached.verification) {
    return c.json({ domain, verified: true }, 200);
  }

  // After the transaction, not before it: an attach that throws now changes nothing, so an event
  // describing a change would be describing one that never happened.
  auditInternal(c, tenant.id, 'domain.added', { domain, username, via: 'internal' });

  const value = `${username}.${baseDomain}`;

  // The record NAME must be the domain itself: verification resolves the domain's CNAME
  // (and serving requires it too). The internal verification token is bookkeeping only;
  // surfacing it as the record name produced instructions that could never verify.
  return c.json({
    domain,
    verification: {
      type: 'CNAME',
      name: domain,
      value,
      instructions: `Add a CNAME record pointing ${domain} to ${value}`,
    },
  });
});

// POST /v1/internal/domain/verify - run the DNS check for a tenant's pending custom domain.
internalRoutes.post('/domain/verify', async (c) => {
  if (!internalSecretOk(c.req.header('x-internal-secret'))) {
    return c.json({ error: 'forbidden' }, 403);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_body' }, 400);
  }

  const username = String(body?.username || '').toLowerCase();
  if (!USERNAME_RE.test(username)) {
    return c.json({ error: 'invalid_request' }, 400);
  }

  const tenant = await TenantService.getByUsername(username);
  if (!tenant) {
    return c.json({ error: 'tenant_not_found' }, 404);
  }
  if (!tenant.customDomain) {
    return c.json({ verified: false }, 200);
  }
  // Already verified earlier -> idempotent success. Answered before the capability check so a
  // tenant that lapses after verifying still gets a truthful answer about its own domain; the
  // check below only gates turning an unverified claim INTO a verified one.
  if (tenant.customDomainVerified) {
    return c.json({ verified: true }, 200);
  }
  const capability = customDomainCapability(tenant);
  if (!capability.allowed) {
    return c.json({ ...capabilityRefusal(capability.state), verified: false }, 402);
  }

  // Captured before the DNS round trip so the result is applied to the domain
  // that was actually checked, not to whatever the row holds afterwards.
  const checkedDomain = tenant.customDomain;

  const check = await DomainService.verifyDomain(checkedDomain, username);
  if (!check.verified) {
    // The reason and the records found let the owner be told what to change.
    return c.json({ verified: false, reason: check.reason, records: check.records }, 200);
  }

  // Null means the domain changed while DNS was being checked.
  if (!(await TenantService.verifyCustomDomain(username, checkedDomain))) {
    return c.json({ verified: false }, 200);
  }
  // Recorded here, not after the bookkeeping below: the tenant is already verified at this point,
  // and the idempotent early return above means a retry would never reach a later audit call. If
  // markVerified threw, the event would be lost permanently for a domain that IS verified.
  auditInternal(c, tenant.id, 'domain.verified', {
    domain: checkedDomain,
    username,
    via: 'internal',
  });

  await DomainService.markVerified(username, checkedDomain);
  addVerifiedDomainOrigin(checkedDomain);

  return c.json({ verified: true }, 200);
});

// POST /v1/internal/claim-blog - idempotently give an Ecency Pro member their free blog.
// The web proxy has already verified the caller is an active Pro member; the shared secret
// protects the endpoint. Creates a standard tenant if none exists and activates it free for a
// year. If the tenant already exists it is returned unchanged (no re-activation, no extension).
internalRoutes.post('/claim-blog', async (c) => {
  if (!internalSecretOk(c.req.header('x-internal-secret'))) {
    return c.json({ error: 'forbidden' }, 403);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_body' }, 400);
  }

  const username = String(body?.username || '').toLowerCase();
  if (!USERNAME_RE.test(username)) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  const title = typeof body?.title === 'string' ? body.title.slice(0, 100) : undefined;
  const description = typeof body?.description === 'string' ? body.description.slice(0, 500) : undefined;

  // The claim carries the same customize step as the paid signup, validated
  // against the same rosters the public create path enforces (routes/tenants.ts).
  // Fail closed on junk rather than dropping it: silently ignoring a chosen
  // template would report a successful claim that looks nothing like the
  // preview the claimant picked.
  const styleTemplate =
    typeof body?.styleTemplate === 'string' ? body.styleTemplate : undefined;
  if (
    styleTemplate !== undefined &&
    !(STYLE_TEMPLATES as readonly string[]).includes(styleTemplate)
  ) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  const accent = typeof body?.accent === 'string' ? body.accent : undefined;
  if (accent !== undefined && !ACCENT_HEX_PATTERN.test(accent)) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  const fontPreset =
    typeof body?.fontPreset === 'string' ? body.fontPreset : undefined;
  if (
    fontPreset !== undefined &&
    !(FONT_PRESET_KEYS as readonly string[]).includes(fontPreset)
  ) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  if (isReservedTenantName(username)) {
    return c.json({ error: 'reserved_name' }, 400);
  }

  try {
    // Build config outside the transaction (pure, no I/O).
    const config = await TenantService.buildConfig(username, {
      title,
      description,
      styleTemplate,
      accent,
      fontPreset,
    });

    const result = await db.transaction<{ created: boolean; row: any }>(async (client) => {
      // Try to create; ON CONFLICT means the tenant already exists. DO UPDATE revives a row the
      // sweep marked 'abandoned' (an unpaid reservation) so a returning Pro member still gets their
      // free blog activated below; a LIVE tenant (WHERE unsatisfied) returns 0 rows and is handed
      // back unchanged (no re-activation, no extension). The revive is gated on the same
      // re-registration quarantine as the public create/subscribe paths, so a claim can't overwrite
      // a just-reclaimed row whose in-flight payment hasn't settled yet.
      //
      // An 'inactive' row is an unpaid reservation (anyone can make one), not a blog: the member's
      // claim activates it. A payment still on its way to it is credited on top of the year (one
      // for a custom domain as standard time, when it does not cover the domain for that long).
      //
      // owner is set to the claimant (= username; claim-blog is a personal Pro blog, owned by its
      // own account) on BOTH insert and revive. Setting it on revive avoids leaving a reclaimed
      // row's stale previous owner in place, and setting it on insert fixes the owner NOT NULL
      // column, which this INSERT previously omitted.
      const inserted = await client.query(
        `INSERT INTO tenants (username, owner, config, subscription_status, subscription_plan)
         VALUES ($1, $1, $2, 'inactive', 'standard')
         ON CONFLICT (username) DO UPDATE
           SET owner = EXCLUDED.owner,
               config = EXCLUDED.config,
               subscription_status = 'inactive',
               updated_at = NOW()
           WHERE (tenants.subscription_status = 'abandoned'
                    AND tenants.updated_at < NOW() - ($3 * INTERVAL '1 hour')
                    AND ${CAUGHT_UP_SQL})
              OR (tenants.subscription_status = 'inactive' AND tenants.owner = EXCLUDED.owner)
         RETURNING *`,
        [username, JSON.stringify(config), ABANDONED_REREGISTER_QUARANTINE_HOURS]
      );

      if (inserted.rowCount === 0) {
        const existing = await client.query(
          `SELECT * FROM tenants WHERE username = $1 FOR UPDATE`,
          [username]
        );
        const row = existing.rows[0];
        // A row that is still 'abandoned' means the DO UPDATE was blocked by the re-registration
        // quarantine, not by a live tenant. Returning it here would report success while skipping
        // activation, leaving the claimant a non-active blog. Reject as retryable so the claim is
        // retried after the quiet period instead. A live tenant (any other status) is a genuine
        // "already exists" and is returned unchanged.
        if (row?.subscription_status === 'abandoned') {
          throw Object.assign(new Error('reclaimed_recently'), { retryable: true });
        }
        return { created: false, row };
      }

      const tenantId = inserted.rows[0].id;
      // Record the free grant for the audit/payment trail (idempotent on the synthetic trx_id).
      await client.query(
        `INSERT INTO payments
           (id, tenant_id, trx_id, block_num, from_account, amount, currency, memo, status, months_credited, processed_at)
         VALUES (gen_random_uuid(), $1, $2, 0, 'ecency-pro', 0, 'USD', $3, 'processed', 12, NOW())
         ON CONFLICT (trx_id) DO NOTHING`,
        [tenantId, `free-claim:${username}`, `pro:claim-blog:${username}`]
      );

      const activated = await client.query(
        `UPDATE tenants
           SET subscription_status = 'active',
               subscription_started_at = NOW(),
               subscription_expires_at = NOW() + INTERVAL '12 months',
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [tenantId]
      );
      return { created: true, row: activated.rows[0] };
    });

    const tenant = mapTenantFromDb(result.row);

    // Publish the config for a freshly-created tenant (non-critical, outside
    // the tx). By username, not the transaction-returned row: publishing a
    // pre-commit snapshot can overwrite a newer config another writer
    // committed in between; publishConfigFile re-reads under the tenant lock.
    if (result.created) {
      try {
        await ConfigService.publishConfigFile(username);
      } catch (err) {
        console.error(`[internal/claim-blog] config generation failed for ${username}:`, err);
      }
    }

    // A claim that found a live tenant is logged too: it is still a Pro member exercising the perk,
    // and `created: false` is what distinguishes it from the grant that actually provisioned a blog.
    auditInternal(c, tenant.id, 'tenant.pro_blog_claimed', {
      username,
      created: result.created,
      plan: tenant.subscriptionPlan,
      subscriptionStatus: tenant.subscriptionStatus,
    });

    return c.json({
      // Surfaced so the claiming UI can tell a fresh provision from an
      // existing tenant returned unchanged: the latter applied NONE of the
      // customization the claimant may have filled in, and reporting it as a
      // plain success would claim otherwise.
      created: result.created,
      tenant: {
        username: tenant.username,
        blogUrl: TenantService.getBlogUrl(tenant),
        subscriptionStatus: tenant.subscriptionStatus,
        subscriptionPlan: tenant.subscriptionPlan,
      },
    });
  } catch (e) {
    const err = e as Error & { retryable?: boolean };
    console.error('[internal/claim-blog] error:', err.message);
    // 503 (transient) so the caller retries the claim after the re-registration quiet period,
    // rather than a permanent failure or a false success.
    if (err.retryable) return c.json({ error: 'reclaimed_recently' }, 503);
    return c.json({ error: 'claim_failed' }, 500);
  }
});

/**
 * POST /v1/internal/hivesigner/reconcile - bring every served tenant's Hivesigner
 * client id into agreement with the app account's on-chain redirect_uris.
 *
 * Called by the scheduled registration job right after it has confirmed what is on
 * chain. Registration and enablement have to be inseparable: a client id on an
 * instance whose URI is not registered is a login button that leads to an error page
 * with no explanation.
 *
 * Deliberately takes NO body. The job says only "look again"; what gets enabled is
 * decided here, from the chain and from each tenant's own row, so a caller holding
 * the shared secret still cannot enable an instance whose URI is not registered.
 *
 * Idempotent, and safe on a schedule: a pass that failed halfway leaves the tenants it
 * did not reach for the next one, which repairs them without anybody being told.
 */
internalRoutes.post('/hivesigner/reconcile', async (c) => {
  if (!internalSecretOk(c.req.header('x-internal-secret'))) {
    return c.json({ error: 'forbidden' }, 403);
  }

  try {
    const result = await reconcileHivesignerClientIds();

    auditInternal(c, null, 'hivesigner.client_ids_reconciled', {
      account: result.account,
      registered: result.registered,
      enabled: result.enabled,
      disabled: result.disabled,
      unchanged: result.unchanged,
      failed: result.failed,
    });

    return c.json(result);
  } catch (e) {
    // The chain read failed, so nothing is known about what is registered. Reported as
    // transient and NOTHING is written: guessing here would switch the login method off
    // for every tenant at once on a single bad RPC response.
    console.error('[internal/hivesigner] reconcile failed:', (e as Error).message);
    return c.json({ error: 'reconcile_failed' }, 503);
  }
});

export default internalRoutes;
