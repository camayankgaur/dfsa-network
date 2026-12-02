#!/usr/bin/env node
// Fetches the DFSA Public Register and writes public/data/dfsa-graph.json.
//
//   node scripts/fetch-dfsa.mjs [options]
//     --delay 1500          ms between requests (default 1500; keep it polite)
//     --limit N             max profiles per category (for testing)
//     --only firm,fund      categories: firm,individual,fund,passported_fund,prohibited
//     --skip-individuals    don't open individual profiles (faster; roles then come from
//                           firm pages only and have no function names)
//     --cache-hours 20      reuse cached pages younger than this (resume after a failure)
//     --debug-html          also copy fetched pages to .cache/debug/ for inspecting markup
//     --out path            output file (default public/data/dfsa-graph.json)
//     --min-firms 50        refuse to overwrite the dataset if fewer firms are parsed
//
// Data comes from https://www.dfsa.ae/public-register/ (public information). Check the
// DFSA website terms of use before scheduling this, keep the delay generous, and credit
// the DFSA as the source wherever the output is shown.
import { mkdirSync, writeFileSync, appendFileSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createClient, robotsAllows } from './lib/http.mjs';
import { PROFILE_PATTERNS, LISTINGS, parseListing, parseFirm, parseIndividual, parseFund, parsePassportedFund, parseProhibited } from './lib/parse.mjs';
import N from './lib/normalize.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => { if (x.startsWith('--')) a.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]); return a }, []));
const BASE = args.base || 'https://www.dfsa.ae';
const delay = +(args.delay || 1500);
const limit = args.limit ? +args.limit : Infinity;
const only = new Set(String(args.only || 'firm,individual,fund,passported_fund,prohibited').split(','));
const out = resolve(root, args.out || 'public/data/dfsa-graph.json');
const minFirms = args['min-firms'] != null ? +args['min-firms'] : (isFinite(limit) ? 0 : 50);
const maxListingPages = +(args['max-pages'] || 600);
const debugDir = join(root, '.cache/debug');
const log = (...a) => console.log(...a);
const client = createClient({ delay, cacheDir: join(root, '.cache/html'), cacheMaxAgeH: +(args['cache-hours'] || 0), userAgent: args['user-agent'] || `dfsa-network-explorer/1.0 (research visualisation; ${process.env.GITHUB_REPOSITORY ? 'https://github.com/' + process.env.GITHUB_REPOSITORY : 'local run'})`, log });

async function page(url) {
  const html = await client.get(url);
  if (html && args['debug-html']) { mkdirSync(debugDir, { recursive: true }); writeFileSync(join(debugDir, createHash('sha1').update(url).digest('hex').slice(0, 10) + '-' + url.split('/').filter(Boolean).slice(-2).join('_').replace(/[^\w.-]+/g, '_') + '.html'), html) }
  return html;
}
const kindOf = url => { const p = new URL(url).pathname; return Object.entries(PROFILE_PATTERNS).find(([, re]) => re.test(p))?.[0] };

async function fromSitemap() {
  const found = new Set(); const queue = [new URL('/sitemap.xml', BASE).href]; const seen = new Set();
  while (queue.length && seen.size < 50) {
    const u = queue.shift(); if (seen.has(u)) continue; seen.add(u);
    let xml; try { xml = await client.get(u, { useCache: false }) } catch (e) { log('  sitemap unavailable:', e.message); break }
    if (!xml) continue;
    for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
      const loc = m[1].replace(/&amp;/g, '&');
      if (/sitemap[^/]*\.xml/i.test(loc)) queue.push(loc); else if (kindOf(loc)) found.add(loc);
    }
  }
  return found;
}

async function fromListing(kind) {
  const start = new URL(LISTINGS[kind], BASE).href;
  const found = new Set(), visited = new Set(), queue = [start];
  let total = null, prohibitedRows = [];
  while (queue.length && visited.size < maxListingPages) {
    const u = queue.shift(); if (visited.has(u)) continue; visited.add(u);
    const html = await page(u); if (!html) continue;
    const r = parseListing(html, u);
    if (total == null) total = r.total;
    const before = found.size;
    r.links.filter(l => kindOf(l) === kind).forEach(l => found.add(l));
    if (kind === 'prohibited') prohibitedRows.push(...parseProhibited(html, u));
    for (const p of r.pages) if (!visited.has(p)) queue.push(p);
    // no pagination links but the page says there are more: probe common page params
    if (!queue.length && found.size > before && total && found.size < total) {
      for (const param of ['ccm_paging_p', 'page', 'p']) {
        const nu = new URL(start); const cur = +(new URL(u).searchParams.get(param) || 1); nu.searchParams.set(param, cur + 1);
        if (!visited.has(nu.href) && (u === start || new URL(u).searchParams.has(param))) { queue.push(nu.href); break }
      }
    }
    if (visited.size % 10 === 0) log(`  ${kind}: ${visited.size} listing pages, ${found.size} profiles${total ? ' of ~' + total : ''}`);
  }
  return { found, total, prohibitedRows };
}

async function main() {
  const t0 = Date.now();
  log(`DFSA register fetch — base ${BASE}, delay ${delay}ms${isFinite(limit) ? ', limit ' + limit : ''}`);
  const robots = await robotsAllows(client, BASE, Object.values(LISTINGS));
  if (!robots.ok) { console.error('robots.txt disallows:', robots.blocked.join(', ')); process.exit(2) }
  const urls = { firm: new Set(), individual: new Set(), fund: new Set(), passported_fund: new Set(), prohibited: new Set() };
  log('Discovering profiles from sitemap…');
  for (const u of await fromSitemap()) { const k = kindOf(u); if (k && only.has(k)) urls[k].add(u) }
  const raw = { firms: [], individuals: [], funds: [], passportedFunds: [], prohibited: [] };
  const totals = {};
  for (const kind of Object.keys(urls)) {
    if (!only.has(kind)) continue;
    log(`Listing ${kind}…`);
    try {
      const r = await fromListing(kind);
      r.found.forEach(u => urls[kind].add(u)); totals[kind] = r.total;
      if (kind === 'prohibited') raw.prohibited.push(...r.prohibitedRows);
    } catch (e) { log(`  listing failed: ${e.message}`) }
    log(`  ${urls[kind].size} ${kind} profile URLs${totals[kind] ? ' (register says ' + totals[kind] + ')' : ''}`);
  }
  const parsers = { firm: parseFirm, individual: parseIndividual, fund: parseFund, passported_fund: parsePassportedFund, prohibited: (h, u) => parseProhibited(h, u)[0] };
  const bucket = { firm: raw.firms, individual: raw.individuals, fund: raw.funds, passported_fund: raw.passportedFunds, prohibited: raw.prohibited };
  const failures = [];
  for (const kind of Object.keys(urls)) {
    if (!only.has(kind) || (kind === 'individual' && args['skip-individuals'])) continue;
    const list = [...urls[kind]].sort().slice(0, limit);
    log(`Fetching ${list.length} ${kind} profiles…`);
    let n = 0;
    for (const u of list) {
      try {
        const html = await page(u); if (!html) { failures.push([u, '404']); continue }
        const rec = parsers[kind](html, u);
        if (rec && (rec.name || rec.ref)) bucket[kind].push(rec); else failures.push([u, 'no name/ref parsed']);
      } catch (e) { failures.push([u, e.message]) }
      if (++n % 25 === 0) log(`  ${kind}: ${n}/${list.length} (${client.count} requests, ${Math.round((Date.now() - t0) / 60000)} min)`);
    }
  }
  mkdirSync(join(root, '.cache'), { recursive: true });
  writeFileSync(join(root, '.cache/dfsa-raw.json'), JSON.stringify(raw, null, 1));
  const graph = N.normalize(raw, { lastUpdated: new Date().toISOString() });
  const errs = N.validate(graph);
  const firmCount = graph.nodes.filter(n => n.type === 'firm' && !n.external).length;
  const summary = [
    `### DFSA register refresh`, ``, `| | count |`, `|---|---:|`,
    ...Object.entries(graph.counts).map(([k, v]) => `| ${k} | ${v} |`),
    ``, `Requests: ${client.count} · failures: ${failures.length} · ${Math.round((Date.now() - t0) / 60000)} min`,
    ...failures.slice(0, 20).map(([u, m]) => `- ${u}: ${m}`),
  ].join('\n');
  log('\n' + summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (errs.length) { console.error('Validation errors:', errs); process.exit(1) }
  if (firmCount < minFirms) { console.error(`Only ${firmCount} firms parsed (minimum ${minFirms}). The register markup may have changed — not overwriting ${out}. Run with --limit 5 --debug-html and adjust scripts/lib/parse.mjs.`); process.exit(1) }
  mkdirSync(dirname(out), { recursive: true });
  if (existsSync(out)) copyFileSync(out, out.replace(/\.json$/, '.previous.json'));
  writeFileSync(out, JSON.stringify(graph) + '\n');
  log(`Wrote ${out} (${graph.nodes.length} nodes, ${graph.edges.length} edges)`);
}
main().catch(e => { console.error(e); process.exit(1) });
