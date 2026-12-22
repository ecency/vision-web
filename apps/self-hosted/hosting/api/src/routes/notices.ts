import { Hono } from 'hono';
import { listExpiryNotices } from '../services/expiry-notices';
import { internalSecretOk } from './internal';

export const noticeRoutes = new Hono();

// GET /v1/notices/expiry - owners to be told that their blog's term is ending. Behind its own
// read-only secret: the caller needs none of what the /v1/internal secret allows.
noticeRoutes.get('/expiry', async (c) => {
  if (!internalSecretOk(c.req.header('x-notices-secret'), 'HOSTING_NOTICES_SECRET')) {
    return c.json({ error: 'forbidden' }, 403);
  }
  return c.json({ notices: await listExpiryNotices() });
});
