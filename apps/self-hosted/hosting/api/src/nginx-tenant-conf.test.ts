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

/** The regex rules of one `map`, in order: first match wins. */
function rulesOf(source: string, variable: string): [RegExp, string][] {
  const start = conf.indexOf(`map ${source} ${variable} {`);
  expect(start).toBeGreaterThan(-1);
  const block = conf.slice(start, conf.indexOf('\n}', start));
  const rules = [...block.matchAll(/^\s*"~\*(.+)"\s+(\S+);$/gm)];
  expect(rules.length).toBeGreaterThan(0);
  return rules.map(([, pattern, value]) => [new RegExp(pattern, 'i'), value]);
}

/** Where nginx sends `path` on the blog of `tenant`; '' = answered by the blog. */
function elsewhere(tenant: string, path: string): string {
  const hit = rulesOf('"$blog $request_path"', '$elsewhere').find(([rule]) =>
    rule.test(`${tenant} ${path}`),
  );
  if (!hit || hit[1] === '""') return '';
  expect(hit[1]).toBe('$ecency_url');
  const [[rule, value]] = rulesOf('$request_path', '$ecency_url');
  return value.replace('$ecency_path', rule.exec(path)!.groups!.ecency_path);
}

describe('posts that are not the blog\'s own', () => {
  it.each([
    '/@alice/my-post',
    '/travel/@alice/my-post',
    '/hive-125125/@alice/my-post/',
    '/%40alice/my-post',
    '/@Alice/my-post',
    '/@alice',
    '/',
    '/blog',
    '/search',
    '/about',
    '/publish',
    '/edit/@alice/my-post',
    '/edit/@bob/post',
    '/static/js/index.js',
    '/config.json',
  ])('a personal blog answers %s itself', (path) => {
    expect(elsewhere('alice', path)).toBe('');
  });

  it.each([
    ['/@bob/post', '/@bob/post'],
    // The form ecency.com serves, so the reader is redirected once.
    ['/travel/@bob/post', '/@bob/post'],
    ['/%40bob/post', '/@bob/post'],
    ['/@bob', '/@bob'],
    ['/@bob/', '/@bob/'],
    ['/@alice.bob/post', '/@alice.bob/post'],
    ['/@alice2/post', '/@alice2/post'],
    ['/@alic/post', '/@alic/post'],
    ['/@bob/alice', '/@bob/alice'],
  ])('a personal blog sends %s to ecency.com', (path, target) => {
    expect(elsewhere('alice', path)).toBe(`https://ecency.com${target}`);
  });

  it('reads the dot in a blog name as a dot', () => {
    expect(elsewhere('a.lice', '/@a.lice/p')).toBe('');
    expect(elsewhere('a.lice', '/@axlice/p')).toBe('https://ecency.com/@axlice/p');
  });

  it('a community blog leaves posts to the API and sends profiles away', () => {
    expect(elsewhere('hive-125125', '/@bob/post')).toBe('');
    expect(elsewhere('hive-125125', '/hive-125125/@bob/post')).toBe('');
    expect(elsewhere('hive-125125', '/@bob')).toBe('https://ecency.com/@bob');
    expect(elsewhere('hive-125125', '/@bob/')).toBe('https://ecency.com/@bob/');
  });

  it('a host without a blog redirects nothing', () => {
    expect(elsewhere('', '/@bob/post')).toBe('');
  });

  it('both servers apply it, each to its own blog name', () => {
    const servers = conf.split(/^server \{/m).slice(1);
    expect(servers).toHaveLength(2);
    expect(servers[0]).toContain('set $blog $tenant_id;');
    expect(servers[1]).toContain('set $blog $custom_tenant_id;');
    for (const server of servers) {
      expect(server).toMatch(/if \(\$elsewhere\) \{\s*return 301 \$elsewhere;\s*\}/);
      expect(server).toContain('auth_request /__post-home;');
      expect(server).toMatch(/location @elsewhere \{\s*return 301 \$ecency_url;\s*\}/);
    }
  });
});
