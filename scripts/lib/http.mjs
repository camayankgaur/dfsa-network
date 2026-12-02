// Polite HTTP client: one request at a time by default, fixed delay with jitter,
// retries with exponential backoff (honours Retry-After), optional on-disk cache.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function createClient({ delay = 1500, retries = 4, cacheDir = '.cache/html', cacheMaxAgeH = 0, userAgent, timeout = 30000, log = console.log } = {}) {
  let last = 0, count = 0;
  mkdirSync(cacheDir, { recursive: true });
  const ua = userAgent || 'dfsa-network-explorer/1.0 (research visualisation; +https://github.com/)';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function get(url, { useCache = true } = {}) {
    const key = createHash('sha1').update(url).digest('hex');
    const file = join(cacheDir, key + '.html');
    if (useCache && cacheMaxAgeH > 0 && existsSync(file) && (Date.now() - statSync(file).mtimeMs) < cacheMaxAgeH * 3600e3) return readFileSync(file, 'utf8');
    for (let attempt = 0; ; attempt++) {
      const wait = last + delay + Math.random() * delay * 0.3 - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now(); count++;
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
        const res = await fetch(url, { headers: { 'User-Agent': ua, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en' }, redirect: 'follow', signal: ctl.signal });
        clearTimeout(t);
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) {
          if (attempt >= retries) throw new Error(`HTTP ${res.status} after ${retries} retries: ${url}`);
          const ra = +res.headers.get('retry-after');
          const back = ra ? ra * 1000 : delay * 2 ** (attempt + 1);
          log(`  ${res.status} — backing off ${Math.round(back / 1000)}s`); await sleep(back); continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
        const text = await res.text();
        try { writeFileSync(file, text) } catch { }
        return text;
      } catch (e) {
        if (attempt >= retries || /HTTP 4\d\d/.test(e.message)) throw e;
        log(`  retry ${attempt + 1}: ${e.message}`); await sleep(delay * 2 ** (attempt + 1));
      }
    }
  }
  return { get, get count() { return count } };
}

// Minimal robots.txt check for User-agent: * groups.
export async function robotsAllows(client, base, paths) {
  let txt = '';
  try { txt = await client.get(new URL('/robots.txt', base).href, { useCache: false }) || '' } catch { return { ok: true, note: 'robots.txt unreachable — continuing' } }
  const rules = []; let applies = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const [k, ...v] = line.split(':'); const key = k.trim().toLowerCase(), value = v.join(':').trim();
    if (key === 'user-agent') applies = value === '*';
    else if (applies && key === 'disallow' && value) rules.push(value);
  }
  const blocked = paths.filter(p => rules.some(r => p.startsWith(r)));
  return { ok: !blocked.length, blocked, rules };
}
