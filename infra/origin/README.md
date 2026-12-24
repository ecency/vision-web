# Web origin nginx config

The vhosts that serve ecency.com from the two origins. They were edited by hand on each
box until now, which meant a change was invisible to review, the two origins drifted from
each other, and a host rebuild lost the lot.

This mirrors `apps/self-hosted/hosting/origin/`, which does the same job for the
blog-hosting origin. Read that README too: the contract is the same one.

## The contract, because this repository is PUBLIC

**Structure is committed. Numbers and addresses are not.**

Anything that tells a reader where a limit sits, or which addresses are trusted, stays on
the host and is pulled in with an `include`, so that a missing file fails closed rather
than silently serving with no protection.

**Wildcard or exact is not a style choice.** nginx accepts a wildcard include that matches
no files, so `include foo*.conf;` reloads happily with whatever that file carried simply
absent. That is only safe when the protection survives without it, which is true of the
allowlists: `include <name>-allow*.conf;` followed by `deny all;` still denies. It is NOT
true of a file that carries the protective directive itself, so `conn-limits.conf` and
`rate-limits.conf` are included EXACTLY and a missing one is a hard startup error.
Verified rather than assumed: removing either now fails `nginx -t` with the filename.

| file | lives | why not here |
|---|---|---|
| `rate-limits.conf` | `/etc/nginx/` **only** | the request-rate thresholds. Committing them would say exactly where the line is and how to sit under it |
| `conn-limits.conf` | `/etc/nginx/` **only** | the concurrency ceiling, for the same reason |
| `verified-crawlers.conf` | `/etc/nginx/` **only** | crawler source addresses |
| `$main_site_peer` (`geo` in `nginx.conf`) and the lists it includes | `/etc/nginx/` **only** | which addresses may connect at all. Used here; without it `nginx -t` fails, so it can not go missing unnoticed |
| `newsletter-relay-allow.conf` | `/etc/nginx/` **only** | who may reach the newsletter service, see the hosting origin README |

What IS committed and deliberately so:

- `proxy_pass` targets, which are loopback only and reachable by nothing off-box. The
  hosting origin already commits the same shape.
- `burst=` values on `limit_req`. A burst is meaningless without the rate it bursts
  against, and the rates are not here. Effective limits are discoverable by anyone
  willing to send a dozen requests and count the 429s, so hiding the shape buys nothing
  while costing reviewability.
- bot-detection patterns, which are public crawler names.

**Comments count as published.** A threshold quoted in a comment is as disclosed as one in
a directive, so the vhost comments name the include rather than the number. The audit
(`scripts/origin-config-audit.mjs`, run from `.github/workflows/typecheck.yml` as
`--self-test` then `--fail`) reads comments for exactly this reason: an earlier version
stripped them and reported a clean run while every rate sat in prose two lines above.

## Why `location /` does not answer HEAD itself

It used to: `if ($request_method = HEAD) { add_header Cache-Control no-store; return 200; }`.
That made every HEAD report a live page whatever the truth was — `GET /@good-karma/points`
answered 307 while `HEAD` answered 200 — so link checkers, uptime probes and crawlers were all
told the wrong thing. Removed 2026-08-20 by **#1578**, which closed #1575 — the PR carries
the change and the before/after measurements, the issue carries the reproduction.

The `always` on the CORS and security `add_header`s is the **other half of the same fix**, not
a tidy-up. While every HEAD was a fabricated 200 those headers applied, because 200 is in
`add_header`'s default status list; deleting the block alone would have made HEAD reach real
404/429/5xx responses with the headers gone. `always` alone fixes nothing either, since an
`add_header` nested inside the `if` suppresses inheritance regardless. `X-Cache-Status`
deliberately keeps its default list: it is a cache diagnostic, not something we owe an error
response.

⛔ Verify this against the origin, never the public hostname. Cloudflare normalises the request
and already answered 307 with headers, so `curl -I https://ecency.com/...` reports the bug as
already fixed.

## What these files depend on

The vhosts reference things defined at `http` level in `/etc/nginx/nginx.conf`, which is
not tracked here because it is mostly stock. A rebuilt origin needs these to exist before
the vhosts will load:

- `map $http_user_agent $is_slow_bot` and `map $is_slow_bot$http_cf_connecting_ip $bot_limit_key`
- `geo $http_cf_connecting_ip $is_verified_crawler` and `map $is_verified_crawler $rl_ssr_key`
- `include /etc/nginx/rate-limits.conf;` placed AFTER those maps, since the zones use the
  variables they define. Exact, not a wildcard: see the contract above
- the `apicache` and SSR `proxy_cache_path` entries
- `map $cookie_active_user $skip_cache` and the other cache-decision maps
- `map $http_user_agent $html_limited_bot`, the crawler class that the SSR `proxy_cache_key`
  appends to `$request_uri`. Its pattern must equal `htmlLimitedBots` in
  `apps/web/next.config.js`; the documented copy and the parity spec live in
  `docs/cache/nginx.md`. Deploying a change to that list means editing the map on every
  origin in the same rollout, otherwise a browser-primed entry is served to the crawler

The other way round, each tracked vhost defines `map ... $skip_rsc` (the page-cache bypass
for client navigation requests) at its top, and the untracked `ecency.com` vhost on the
same box uses it too. That vhost needs the tracked file loaded. Do not define the map a
second time elsewhere: a second definition silently replaces this one.

## Restoring an origin

```bash
# 1. the parts that are not in git, first, so nothing serves unprotected
#    (rate-limits.conf, verified-crawlers.conf, newsletter-relay-allow.conf)

# 2. the vhost for this origin
cp infra/origin/eu.ecency.com.conf /etc/nginx/sites-enabled/eu.ecency.com   # or us

# 3. verify BEFORE reloading
nginx -t && systemctl reload nginx
```

Never test with a scratch config that omits the `user` directive: doing that once reset
`/var/lib/nginx` ownership and the whole site answered 200 with an empty body.

## Keeping the two origins in step

EU and US are separate machines with near-identical vhosts. A change to one is almost
always a change to both, and the limit on the newsletter subscribe path is a worked
example of why: while only one origin had it, the protection was bypassable simply by
being routed to the other.

The files here differ only where they must. Diff them before assuming a difference is
intentional.
