/**
 * Domain Service
 *
 * Handles custom domain verification
 */

import { promises as dns } from 'dns';
import { db, type SqlExecutor } from '../db/client';
import { nanoid } from 'nanoid';
import { AuditService } from './audit-service';
import { TenantService } from './tenant-service';
import {
  type DomainVerification,
  type DomainVerificationRow,
  type Tenant,
  mapDomainVerificationFromDb,
} from '../types';

const baseDomain = process.env.BASE_DOMAIN || 'blogs.ecency.com';

/** Days the instructions give for pointing DNS at us. Bookkeeping: nothing enforces it. */
const VERIFICATION_WINDOW_DAYS = 7;

/**
 * Give the tenant a verification record for the domain it now holds.
 *
 * Records for domains it no longer holds are dropped, but a record for THIS domain is kept as
 * it stands. Its created_at is what the release sweep dates the claim by, so replacing it on
 * every submit let a holder restart the claim clock indefinitely by re-posting the same domain.
 * Keeping the earliest record means the window runs from the first time the domain was asked
 * for, which is the honest reading of "how long has this claim been unverified".
 *
 * Runs on the caller's executor so it commits with the claim, never separately.
 */
async function issueVerification(
  exec: SqlExecutor,
  tenantId: string,
  domain: string
): Promise<DomainVerification> {
  const normalized = domain.toLowerCase();

  await exec.query(
    'DELETE FROM domain_verifications WHERE tenant_id = $1 AND domain <> $2',
    [tenantId, normalized]
  );

  const existing = await exec.query<DomainVerificationRow>(
    `SELECT * FROM domain_verifications
      WHERE tenant_id = $1 AND domain = $2
      ORDER BY created_at ASC
      LIMIT 1`,
    [tenantId, normalized]
  );
  if (existing.rows[0]) return mapDomainVerificationFromDb(existing.rows[0]);

  const token = '_ecency-verify.' + nanoid(16);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + VERIFICATION_WINDOW_DAYS);

  const created = await exec.query<DomainVerificationRow>(
    `INSERT INTO domain_verifications
     (tenant_id, domain, verification_token, verification_method, expires_at)
     VALUES ($1, $2, $3, 'cname', $4)
     RETURNING *`,
    [tenantId, normalized, token, expiresAt]
  );

  return mapDomainVerificationFromDb(created.rows[0]);
}

/** Why a domain did not verify. */
export type DomainCheckReason =
  /** No CNAME on the name and nothing else either (or the name does not exist). */
  | 'no_record'
  /** No CNAME, but other records on the name, which a CNAME cannot sit beside. */
  | 'other_records'
  /** A CNAME, pointing somewhere other than this tenant's subdomain. */
  | 'wrong_target'
  /** DNS itself failed (timeout, SERVFAIL), so nothing is known about the record. */
  | 'lookup_failed';

export interface DomainRecord {
  type: 'A' | 'AAAA' | 'TXT' | 'MX' | 'CNAME';
  value: string;
}

/** Result of a DNS check. `records` lists what was found instead, for other_records/wrong_target. */
export interface DomainCheck {
  verified: boolean;
  reason?: DomainCheckReason;
  records?: DomainRecord[];
}

/**
 * The records are echoed to the owner's browser, which only needs enough to recognise them:
 * a few per type, each clipped, so a name with many records or a long TXT stays a short reply.
 */
const MAX_RECORDS_PER_TYPE = 3;
const MAX_RECORD_LENGTH = 64;

const clip = (value: string) =>
  value.length > MAX_RECORD_LENGTH ? value.slice(0, MAX_RECORD_LENGTH - 3) + '...' : value;

/** Lowercase, without the trailing dot some resolvers include. */
const cleanHostname = (name: string) => name.toLowerCase().replace(/\.$/, '');

/**
 * How long each extra lookup may take. The verify call sits behind the web proxy's own time
 * limit, and some DNS servers drop queries (AAAA most often), which the resolver would retry
 * with backoff well past it. A lookup that runs out only leaves its records off the list.
 */
const OTHER_RECORD_LOOKUP_MS = 2500;

function withinLookupTime<T>(lookup: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ETIMEOUT')), OTHER_RECORD_LOOKUP_MS);
  });
  return Promise.race([lookup, expiry]).finally(() => clearTimeout(timer));
}

/** DNS answers that mean "nothing of that type here", as opposed to "no answer". */
const EMPTY_ANSWER_CODES = new Set(['ENODATA', 'ENOTFOUND']);

/** The `code` of a DNS error (ENODATA, ETIMEOUT, ...), if the rejection carries one. */
function dnsErrorCode(reason: unknown): string | undefined {
  if (typeof reason !== 'object' || reason === null || !('code' in reason)) return undefined;
  const { code } = reason as { code: unknown };
  return typeof code === 'string' ? code : undefined;
}

/**
 * The A, AAAA, TXT and MX records on the name, the record types a DNS host most often keeps on
 * a name (an address, a verification string, mail) that a CNAME cannot sit beside. `complete` is false when any lookup failed or ran
 * out of time without saying the type is empty, so an empty list then means "unknown".
 */
async function otherRecords(domain: string): Promise<{ records: DomainRecord[]; complete: boolean }> {
  const [a, aaaa, txt, mx] = await Promise.allSettled([
    withinLookupTime(dns.resolve4(domain)),
    withinLookupTime(dns.resolve6(domain)),
    withinLookupTime(dns.resolveTxt(domain)),
    withinLookupTime(dns.resolveMx(domain)),
  ]);
  const values = (type: DomainRecord['type'], found: string[]): DomainRecord[] =>
    found.slice(0, MAX_RECORDS_PER_TYPE).map((value) => ({ type, value: clip(value) }));

  const complete = [a, aaaa, txt, mx].every(
    (r) => r.status === 'fulfilled' || EMPTY_ANSWER_CODES.has(dnsErrorCode(r.reason) ?? ''),
  );
  return {
    complete,
    records: [
      ...(a.status === 'fulfilled' ? values('A', a.value) : []),
      ...(aaaa.status === 'fulfilled' ? values('AAAA', aaaa.value) : []),
      // A TXT record arrives as chunks of one string.
      ...(txt.status === 'fulfilled' ? values('TXT', txt.value.map((chunks) => chunks.join(''))) : []),
      ...(mx.status === 'fulfilled' ? values('MX', mx.value.map((record) => record.exchange)) : []),
    ],
  };
}

/** Outcome of an attach. A null verification means the domain was already verified. */
export interface DomainAttachment {
  tenant: Tenant;
  verification: DomainVerification | null;
}

export const DomainService = {
  /**
   * Attach a custom domain to a tenant, claim and verification record together.
   *
   * ONE transaction, and the only way either rail attaches a domain. Split across two commits,
   * as this was, there were windows in which a tenant held a domain with no record backing it:
   * the release sweep dates a claim by that record, so a sweep landing in one of them cleared a
   * claim seconds old, and a failed insert left the tenant holding a domain whose previous
   * record had already been deleted. Neither state exists now: the claim and the record commit
   * together or not at all.
   *
   * Re-submitting a domain the tenant already holds VERIFIED returns verification null and
   * leaves everything alone. Re-issuing it would delete the live record, and the origin sync
   * would drop the vhost and certificate with it. Whether the domain was unchanged is decided
   * inside the UPDATE rather than from an earlier read, which a concurrent update could stale.
   *
   * Throws DomainInUseError if another tenant holds the domain, and 'Tenant not found' if the
   * username matches no row.
   */
  async attachDomain(username: string, domain: string): Promise<DomainAttachment> {
    return db.transaction(async (client) => {
      const tenant = await TenantService.setCustomDomain(client, username, domain);
      if (tenant.customDomainVerified) return { tenant, verification: null };

      const verification = await issueVerification(client, tenant.id, domain);
      return { tenant, verification };
    });
  },

  /**
   * Free a domain another tenant claimed but never verified, when its record points at `username`.
   *
   * A claim proves nothing and can be renewed, so on its own it could keep a domain from its owner.
   * Only the owner can publish the record. A verified claim is never touched. Returns whether the
   * domain was freed; the caller then attaches it as usual.
   */
  async releaseUnprovenClaim(domain: string, username: string): Promise<boolean> {
    // This answers someone adding a domain, so a DNS server that is slow counts as no proof.
    const check = await withinLookupTime(this.verifyDomain(domain, username)).catch(() => null);
    if (!check?.verified) return false;
    const holder = await db.transaction(async (client) => {
      const freed = await client.query<{ id: string }>(
        `UPDATE tenants
            SET custom_domain = NULL,
                custom_domain_verified_at = NULL,
                updated_at = NOW()
          WHERE custom_domain = $1 AND custom_domain_verified = false AND username <> $2
          RETURNING id`,
        [domain.toLowerCase(), username.toLowerCase()]
      );
      const tenant = freed.rows[0];
      if (!tenant) return null;
      await client.query('DELETE FROM domain_verifications WHERE tenant_id = $1 AND domain = $2', [
        tenant.id,
        domain.toLowerCase(),
      ]);
      return tenant;
    });
    if (!holder) return false;
    void AuditService.log({
      tenantId: holder.id,
      eventType: 'domain.released',
      eventData: { domain, releasedTo: username },
    });
    return true;
  },

  /**
   * Verify domain via DNS lookup.
   * Only accepts an exact CNAME match to the tenant's subdomain, so a domain pointed at another
   * tenant is never validated. A failure says why, so the owner can be told what to change
   * instead of being sent back to retry the same broken record.
   */
  async verifyDomain(domain: string, username: string): Promise<DomainCheck> {
    const expectedTarget = (username + '.' + baseDomain).toLowerCase();

    let targets: string[];
    try {
      targets = (await dns.resolveCname(domain)).map(cleanHostname);
    } catch (err: any) {
      console.log('[DomainService] DNS lookup failed for', domain, err?.code);
      // ENOTFOUND: the name does not exist, so nothing else can be on it either.
      if (err?.code === 'ENOTFOUND') return { verified: false, reason: 'no_record' };
      if (err?.code !== 'ENODATA') return { verified: false, reason: 'lookup_failed' };

      // The name exists but answers no CNAME. A CNAME cannot share a name with any other
      // record, so records found here are what hides it (or a proxy answering with its own
      // addresses). Records any lookup found are named even if another lookup failed.
      const { records, complete } = await otherRecords(domain);
      if (records.length > 0) return { verified: false, reason: 'other_records', records };
      // Nothing found is only "no record" when every lookup said so; a lookup that failed
      // leaves it unknown, and "add a CNAME" would be wrong advice if a record does sit there.
      return { verified: false, reason: complete ? 'no_record' : 'lookup_failed' };
    }

    // ONLY an exact match to this tenant's subdomain. Accepting any other would let one tenant
    // claim a domain pointed at another.
    if (targets.includes(expectedTarget)) return { verified: true };

    return {
      verified: false,
      reason: 'wrong_target',
      records: targets.slice(0, MAX_RECORDS_PER_TYPE).map((value) => ({
        type: 'CNAME' as const,
        value: clip(value),
      })),
    };
  },

  /**
   * Mark domain as verified
   */
  async markVerified(username: string, domain: string): Promise<void> {
    const tenant = await db.queryOne<{ id: string }>(
      'SELECT id FROM tenants WHERE username = $1',
      [username]
    );

    if (!tenant) return;

    await db.query(
      `UPDATE domain_verifications
       SET verified = true, verified_at = NOW()
       WHERE tenant_id = $1 AND domain = $2`,
      [tenant.id, domain.toLowerCase()]
    );
  },
};

// getExpiredVerifications and cleanupExpiredVerifications were here, wired to nothing since they
// were written. They are deleted rather than wired up: a record's expires_at is bookkeeping shown
// in the DNS instructions, while the record itself now DATES the claim for the release sweep, so
// deleting records on that expiry would hand the sweep a claim with no date and free a domain
// early. Stale records are removed with the claim they belong to, by releaseUnverifiedDomains and
// by removeCustomDomain.

export default DomainService;
