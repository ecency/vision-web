import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const conf = readFileSync(fileURLToPath(new URL('../../nginx-multi-tenant.conf', import.meta.url)), 'utf8');

describe('nginx-multi-tenant.conf', () => {
  // The landing page of the service arrives with its own host name and no tenant.
  it('takes a tenant from the header only, never from a bare host name', () => {
    expect(conf).toMatch(/map \$x_tenant_safe \$custom_tenant_id \{\s*default \$x_tenant_safe;\s*\}/);
  });

  // The container only sees the host's proxy; the reader is in the header it sets.
  it('gives the API the address of the reader', () => {
    const blocks = conf.match(/location = \/__tenant-meta \{[\s\S]*?\n    \}/g) ?? [];
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(block).toContain('proxy_set_header X-Forwarded-For $http_x_real_ip;');
      expect(block).not.toContain('$remote_addr');
      expect(block).not.toContain('$proxy_add_x_forwarded_for');
    }
  });
});
