/**
 * Which owners have to be told that their blog's term is ending. Hosting sends nothing itself:
 * the notification service polls this list and sends each notice once.
 */

import { db } from '../db/client';
import { type Tenant, mapTenantFromDb } from '../types';
import { EXPIRED_BLOGS_ONLINE_UNTIL, PRO_GRACE_DAYS, offlineAt } from './subscription';
import { TenantService } from './tenant-service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days before the term ends that the first notice goes out. */
export const EXPIRING_NOTICE_DAYS = 7;
/** Days before the blog goes offline that the last notice goes out. */
export const OFFLINE_NOTICE_DAYS = 3;

export type ExpiryStage = 'expiring' | 'expired' | 'offline_soon';

export interface ExpiryNotice {
  /** The same for every read of one notice, and new for the next term. */
  id: string;
  username: string;
  owner: string;
  blogUrl: string;
  stage: ExpiryStage;
  expiresAt: string;
  offlineAt: string;
}

/** The notice a tenant is due right now, or null. */
export function expiryNotice(
  tenant: Tenant,
  now: Date = new Date(),
  graceDays: number = PRO_GRACE_DAYS
): ExpiryNotice | null {
  const { subscriptionStatus, subscriptionExpiresAt: expiresAt } = tenant;
  if (!expiresAt || (subscriptionStatus !== 'active' && subscriptionStatus !== 'expired')) return null;

  // An active row past its date is expired already: only the hourly sweep has not marked it.
  const offline = offlineAt({ subscriptionStatus: 'expired', subscriptionExpiresAt: expiresAt }, graceDays);
  if (!offline || offline <= now) return null;

  let stage: ExpiryStage;
  if (expiresAt > now) {
    if (expiresAt.getTime() - now.getTime() > EXPIRING_NOTICE_DAYS * DAY_MS) return null;
    stage = 'expiring';
  } else {
    stage = offline.getTime() - now.getTime() > OFFLINE_NOTICE_DAYS * DAY_MS ? 'expired' : 'offline_soon';
  }

  return {
    id: `${tenant.username}-${stage}-${Math.floor(expiresAt.getTime() / 1000)}`,
    username: tenant.username,
    owner: tenant.owner,
    blogUrl: TenantService.getBlogUrl(tenant),
    stage,
    expiresAt: expiresAt.toISOString(),
    offlineAt: offline.toISOString(),
  };
}

export async function listExpiryNotices(now: Date = new Date()): Promise<ExpiryNotice[]> {
  // A term that ended longer ago than the grace window gives no notice (see offlineAt).
  const oldest = now < EXPIRED_BLOGS_ONLINE_UNTIL ? new Date(0) : new Date(now.getTime() - PRO_GRACE_DAYS * DAY_MS);
  const result = await db.query(
    `SELECT * FROM tenants
      WHERE subscription_status IN ('active', 'expired')
        AND subscription_expires_at <= $1
        AND subscription_expires_at >= $2
      ORDER BY subscription_expires_at DESC`,
    [new Date(now.getTime() + EXPIRING_NOTICE_DAYS * DAY_MS), oldest]
  );
  return result.rows.map((row) => expiryNotice(mapTenantFromDb(row), now)).filter((n) => n !== null);
}
