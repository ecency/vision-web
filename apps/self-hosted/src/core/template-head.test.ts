import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * template.html is served two ways. Managed hosting runs it through nginx SSI, whose include
 * injects the tenant's own <title>. Everything else (the self-hosted image, a static host, the
 * free bundle) serves it verbatim, where SSI directives are inert comments. Each way must end
 * up with exactly one <title>: two is invalid HTML and search engines may pick the wrong one.
 */
const template = readFileSync(new URL('../../template.html', import.meta.url), 'utf8');

/** Removes comments until none is left, so one revealed by an earlier removal goes too. */
function stripComments(html: string): string {
  let previous: string;
  let current = html;
  do {
    previous = current;
    current = current.replace(/<!--[\s\S]*?-->/g, '');
  } while (current !== previous);
  return current;
}
const titles = (html: string) => html.match(/<title>[^<]*<\/title>/g) ?? [];

/**
 * nginx SSI for this template: the include is replaced by the meta snippet and every
 * `if` block whose condition cannot hold is dropped. The only conditions the template may
 * use are ones that are false on every request, so they are evaluated as false here.
 */
function renderWithSsi(html: string, injected: string): string {
  return html
    .replace('<!--# include virtual="/__tenant-meta" -->', injected)
    .replace(/<!--# if expr="[^"]*" -->[\s\S]*?<!--# endif -->/g, '');
}

describe('template.html head', () => {
  it('has exactly the fallback title when served without SSI', () => {
    expect(titles(stripComments(template))).toEqual(['<title>Ecency Blog</title>']);
  });

  it('has exactly the tenant title when nginx SSI injects one', () => {
    const served = stripComments(renderWithSsi(template, '<title>Tenant blog</title>'));
    expect(titles(served)).toEqual(['<title>Tenant blog</title>']);
  });

  it('keeps the include the SSI rendering depends on', () => {
    expect(template).toContain('<!--# include virtual="/__tenant-meta" -->');
  });

  it('guards the fallback with a condition no request meets', () => {
    // renderWithSsi treats every if block as false, so the condition itself is pinned here:
    // no HTTP request uses this method, so nginx always drops the block (checked in nginx).
    expect(template).toMatch(
      /<!--# if expr="\$request_method = NO_SSI_FALLBACK" -->\s*<title>Ecency Blog<\/title>\s*<!--# endif -->/
    );
  });
});
