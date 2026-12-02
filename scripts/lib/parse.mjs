// HTML parsers for DFSA Public Register pages.
// The register renders label/value pairs ("DFSA Reference Number:" → "F006541") and simple
// tables. Each parser works on the page's visible text lines first (robust to markup
// changes), then reads <table> rows and links when they exist. If the site changes,
// run `npm run fetch:test` (saves HTML to .cache/debug) and adjust the label lists below.
import { load } from 'cheerio';

export const PROFILE_PATTERNS = {
  firm: /\/public-register\/firms\/[^/?#]+\/?$/i,
  individual: /\/public-register\/individuals\/[^/?#]+\/?$/i,
  fund: /\/public-register\/funds(?:-\d+)?\/(?:sub_funds\/)?[^/?#]+\/?$/i,
  passported_fund: /\/public-register\/passport-funds\/[^/?#]+\/?$/i,
  prohibited: /\/public-register\/prohibited-individuals\/[^/?#]+\/?$/i,
};
export const LISTINGS = {
  firm: '/public-register/firms',
  individual: '/public-register/individuals',
  fund: '/public-register/funds',
  passported_fund: '/public-register/passport-funds',
  prohibited: '/public-register/prohibited-individuals',
};

const BOILERPLATE = [/^under the rule 9\.8\.3/i, /^additional notices$/i, /^for better web experience/i, /^check public register$/i, /^back to /i, /^dfsa$/i, /^dfsa \| the independent regulator/i];
const DATE = /^(\d{1,2}[-\s\/][A-Za-z]{3,9}[-\s\/]\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})$/;
const REF = { F: /^F\d{5,7}$/i, I: /^I\d{5,7}$/i, C: /^C\d{5,7}[A-Z]{0,2}$/i };
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

export function pageLines(html) {
  const $ = typeof html === 'string' ? load(html) : html;
  $('script,style,noscript,svg,header,footer,nav,iframe,form,button,select').remove();
  const root = $('main').length ? $('main').first() : $('body');
  root.find('br').replaceWith('\n');
  root.find('p,div,li,tr,td,th,h1,h2,h3,h4,h5,h6,dt,dd,section,article,label,table,ul,ol,strong,b,span,a').each((_, el) => { $(el).prepend('\n'); $(el).append('\n') });
  const lines = root.text().split('\n').map(clean).filter(Boolean).filter(l => !BOILERPLATE.some(re => re.test(l)));
  // split "Label: value" on one line into two lines when the label is known
  const out = [];
  for (const l of lines) {
    const m = l.match(/^([A-Za-z][A-Za-z /&()'-]{2,40}):\s*(.+)$/);
    if (m && KNOWN_LABELS.has(norm(m[1]))) { out.push(m[1]); out.push(m[2]) } else out.push(l.replace(/:$/, ''));
  }
  return out;
}
const norm = s => clean(s).toLowerCase().replace(/:$/, '');
const KNOWN_LABELS = new Set([
  'name', 'legal status', 'dfsa reference number', 'reference number', 'address', 'telephone number', 'date of licence', 'date of license', 'date of registration',
  'endorsements', 'financial service', 'financial services', 'trading name', 'trading names', 'type of firm', 'firm type', 'status', 'website', 'individual type', 'functions',
  'effective date', 'withdrawal date', 'comments', 'date withdrawn', 'fund name', 'fund type', 'type of fund', 'fund category', 'category', 'fund manager',
  'fund manager address', 'fund manager and registered office address', 'fund manager regulator', 'appointed agent', 'private/public fund', 'jurisdictions passported to',
  'fund registered office address', 'start date', 'title', 'date of use', 'restriction', 'decision notice', 'date', 'type', 'domicile', 'fund domicile', 'umbrella fund',
]);

function field(lines, labels, from = 0, to = lines.length) {
  const want = labels.map(norm);
  for (let i = from; i < to; i++) {
    if (want.includes(norm(lines[i]))) {
      const v = lines[i + 1];
      if (v != null && !KNOWN_LABELS.has(norm(v))) return { value: v, index: i + 1 };
      return { value: '', index: i };
    }
  }
  return { value: '', index: -1 };
}
const val = (lines, ...labels) => field(lines, labels).value;
function section(lines, labels, stop) {
  const f = field(lines, labels); if (f.index < 0 || !f.value) return [];
  const out = [];
  for (let i = f.index; i < lines.length; i++) {
    const l = lines[i];
    if (KNOWN_LABELS.has(norm(l)) || (stop && stop(l, i))) break;
    if (REF.I.test(l) || REF.F.test(l) || REF.C.test(l)) { out.pop(); break }
    out.push(l);
  }
  return out;
}
function tables($) {
  const res = [];
  $('table').each((_, t) => {
    const head = $(t).find('thead th, tr:first-child th').map((_, th) => clean($(th).text()).toLowerCase()).get();
    $(t).find('tbody tr, tr').each((_, tr) => {
      const cells = $(tr).find('td').map((_, td) => ({ text: clean($(td).text()), href: $(td).find('a[href]').attr('href') || '' })).get();
      if (cells.length) res.push({ head, cells });
    });
  });
  return res;
}

/* ---------- live-site helpers: the register renders .tab-pane > .table-row > .col cells ---------- */
const LABELS = ['Fund Manager and Registered Office Address', 'Status of Restriction / Prohibition (Ongoing / Past)', 'Status of Restriction / Prohibition', 'Date of Restriction / Prohibition',
  'Fund Registered Office Address', 'Jurisdictions Passported to', 'Appointed Agent Address', 'Fund Manager Regulator', 'Fund Manager Address', 'DFSA Reference Number',
  'Date of Incorporation', 'Date of Registration', 'Private/Public Fund', 'Financial Services', 'Financial Service', 'Telephone Number', 'Reference Number', 'Withdrawal Date',
  'Individual type', 'Effective Date', 'Appointed Agent', 'Date of Licence', 'Date of License', 'Trading Names', 'Date Withdrawn', 'Type of Firm', 'Trading Name', 'Legal Status',
  'Endorsements', 'Fund Manager', 'Jurisdiction', 'Fax Number', 'Fund Type', 'Fund Name', 'Firm Name', 'Functions', 'Comments', 'Address', 'Status', 'Name'];
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const LABEL_RES = LABELS.map(L => [L.toLowerCase(), new RegExp('^' + reEsc(L) + '\\s*:?\\s*(.*)$', 'i')]);
function textLines($, el) {
  const c = $(el).clone(); c.find('script,style').remove(); c.find('br').replaceWith('\n');
  c.find('p,div,li,span,strong,b,label,a,h1,h2,h3,h4,h5,h6,dt,dd,td,th,small,em').each((_, e) => { $(e).prepend('\n'); $(e).append('\n') });
  return c.text().split('\n').map(clean).filter(Boolean);
}
function rowsIn($, scope) {
  return $(scope).find('.table-row').map((_, r) => {
    const $r = $(r); const href = $r.is('a') ? ($r.attr('href') || '') : ($r.find('a[href]').first().attr('href') || '');
    return { href, cols: $r.find('.col').map((_, c) => [textLines($, c)]).get() };
  }).get();
}
function cellKV(lines) {
  if (!lines || !lines.length) return null;
  for (const [k, re] of LABEL_RES) { const m = lines[0].match(re); if (m) return { label: k, values: [m[1], ...lines.slice(1)].map(clean).filter(Boolean) } }
  return null;
}
const cellValue = lines => { const kv = cellKV(lines); return kv ? kv.values.join(' ') : (lines || []).join(' ') };
function paneFields($, scope) {
  const f = {};
  for (const r of rowsIn($, scope)) for (const c of r.cols) { const kv = cellKV(c); if (kv && !(kv.label in f)) f[kv.label] = kv.values }
  return f;
}
const one = (f, ...ks) => { for (const k of ks) { const v = f[k.toLowerCase()]; if (v && v.length) return v.join(' ') } return '' };
const nameKey = s => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const noticeKind = t => /waiver/i.test(t) ? 'Waiver Notice' : /modification/i.test(t) ? 'Modification Notice' : /restriction/i.test(t) ? 'Restriction' : 'Regulatory Action';

const abs = (href, base) => { try { return new URL(href, base).href } catch { return '' } };

/* ---------------- firm ---------------- */
export function parseFirm(html, url) {
  const $ = load(html);
  if ($('#firms .table-row').length) return parseFirmLive($, url);
  const lines = pageLines(load(html));
  const name = val(lines, 'Name') || clean($('h1').first().text());
  const ref = (val(lines, 'DFSA Reference Number', 'Reference number').match(/F\d{5,7}/i) || [lines.find(l => REF.F.test(l)) || ''])[0] || '';
  const licensedOn = val(lines, 'Date of Licence', 'Date of License', 'Date of Registration');
  const isAuditor = lines.some(l => /^audit services$/i.test(l)) || (lines.includes('Date of Registration') && lines.some(l => /audit principal/i.test(l)));
  let activities = section(lines, ['Financial Service', 'Financial Services']);
  if (!activities.length && isAuditor) { // auditors: scope lines follow the registration date
    const f = field(lines, ['Date of Registration']);
    for (let i = f.index + 1; i < lines.length && !REF.I.test(lines[i + 1] || '') && !REF.I.test(lines[i]); i++) { if (KNOWN_LABELS.has(norm(lines[i]))) break; activities.push(lines[i]) }
  }
  const rec = {
    kind: 'firm', ref: ref.toUpperCase(), name, url,
    legalStatus: val(lines, 'Legal Status'), tradingName: val(lines, 'Trading Name', 'Trading Names'), address: val(lines, 'Address'),
    licensedOn, endorsements: section(lines, ['Endorsements']), activities,
    firmType: val(lines, 'Type of Firm', 'Firm Type') || (isAuditor ? 'Registered Auditor' : ''),
    status: val(lines, 'Status'), individuals: [], notices: [],
  };
  // individuals: tables first
  for (const t of tables($)) {
    const i = t.cells.findIndex(c => REF.I.test(c.text)); if (i < 0) continue;
    const dates = t.cells.filter(c => DATE.test(c.text)).map(c => c.text);
    const fnIdx = t.head.findIndex(h => /function/.test(h));
    const statusCell = t.cells.find(c => /authorised|withdrawn|principal|partner/i.test(c.text) && !REF.I.test(c.text));
    const nameCell = t.cells[i - 1] || t.cells.find(c => c.href) || {};
    rec.individuals.push({ ref: t.cells[i].text.toUpperCase(), name: nameCell.text || '', status: statusCell ? statusCell.text : '', from: dates[0] || '', to: dates[1] || '', functions: fnIdx >= 0 && t.cells[fnIdx] ? t.cells[fnIdx].text.split(/\s*,\s*/) : [], url: abs(nameCell.href || '', url) });
  }
  if (!rec.individuals.length) {
    for (let i = 0; i < lines.length; i++) {
      if (!REF.I.test(lines[i])) continue;
      const p = { ref: lines[i].toUpperCase(), name: lines[i - 1] || '', status: '', from: '', to: '', functions: [] };
      for (let j = i + 1; j < Math.min(lines.length, i + 6) && !REF.I.test(lines[j]) && !REF.I.test(lines[j + 1] || ''); j++) {
        if (DATE.test(lines[j])) { if (!p.from) p.from = lines[j]; else if (!p.to) p.to = lines[j] }
        else if (/authorised|withdrawn|principal|partner/i.test(lines[j]) && !p.status) p.status = lines[j];
        else if (!p.functions.length && /director|officer|manager|partner|principal/i.test(lines[j])) p.functions = lines[j].split(/\s*,\s*/);
      }
      rec.individuals.push(p);
    }
  }
  // individual profile links (gives exact URLs)
  $('a[href]').each((_, a) => { const h = $(a).attr('href'); if (PROFILE_PATTERNS.individual.test(new URL(h, 'https://x/').pathname)) { const t = clean($(a).text()); const p = rec.individuals.find(x => x.name && t && x.name.toLowerCase() === t.toLowerCase()); if (p && !p.url) p.url = abs(h, url) } });
  // notices: waiver / modification / decision links on the profile
  $('a[href]').each((_, a) => {
    const $a = $(a), t = clean($a.text()), h = $a.attr('href') || '';
    if (!t || t.length > 200 || $a.closest('header,nav,footer,.header,.footer,.mobile-nav,[class*=menu],[class*=nav]').length) return;
    if (!/\.pdf($|\?)|download_file|\/application\/files\//i.test(h)) return; // notices are documents, not site pages
    if (/waiver|modification|decision|notice|regulatory action|restriction|censure|fine/i.test(t + ' ' + h)) rec.notices.push({ title: t, url: abs(h, url), kind: noticeKind(t + ' ' + h) });
  });
  return rec;
}


function parseFirmLive($, url) {
  const det = $('#firms'); const f = paneFields($, det);
  const rows = rowsIn($, det);
  const activities = [];
  const fsIdx = rows.findIndex(r => r.cols[0] && /^financial services?$/i.test((r.cols[0][0] || '')));
  if (fsIdx >= 0) for (const r of rows.slice(fsIdx + 1)) { const v = clean((r.cols[0] || []).join(' ')); if (v && !cellKV(r.cols[0])) activities.push(v) }
  const isAuditor = activities.some(a => /^audit services$/i.test(a));
  const rec = {
    kind: 'firm', url, name: one(f, 'Name') || clean($('h1').first().text()),
    ref: ((one(f, 'DFSA Reference Number', 'Reference Number').match(/F\d{5,7}/i) || [''])[0]).toUpperCase(),
    legalStatus: one(f, 'Legal Status'), tradingName: one(f, 'Trading Name', 'Trading Names'), address: one(f, 'Address'),
    licensedOn: one(f, 'Date of Licence', 'Date of License', 'Date of Registration'),
    endorsements: (f['endorsements'] || []).filter(Boolean), activities,
    firmType: one(f, 'Type of Firm') || (isAuditor ? 'Registered Auditor' : ''), status: one(f, 'Status'), individuals: [], notices: [],
  };
  for (const r of rowsIn($, '#individuals')) {
    const cols = r.cols.map(cellValue); const i = cols.findIndex(c => REF.I.test(c)); if (i < 0) continue;
    const dates = cols.slice(i + 1).filter(c => DATE.test(c));
    const type = cols[i + 1] && !DATE.test(cols[i + 1]) ? cols[i + 1] : '';
    rec.individuals.push({ ref: cols[i].toUpperCase(), name: cols[i - 1] || '', status: type, from: dates[0] || '', to: dates[1] || '', functions: [], url: r.href ? abs(r.href, url) : '' });
  }
  for (const r of rowsIn($, '#regulatory')) {
    const cols = r.cols.map(cellValue).filter(Boolean); if (!cols.length || /^title$/i.test(cols[0])) continue;
    const date = cols.find(c => DATE.test(c)) || '';
    const title = cols[0], cat = cols.find((c, k) => k > 0 && c !== date) || '';
    rec.notices.push({ title, kind: noticeKind(cat + ' ' + title), date, url: r.href ? abs(r.href, url) : url + '#regulatory', category: cat });
  }
  return rec;
}

/* ---------------- individual ---------------- */
export function parseIndividual(html, url) {
  const $ = load(html);
  if ($('#individuals .table-row').length) return parseIndividualLive($, url);
  const lines = pageLines(load(html));
  const name = val(lines, 'Name') || clean($('h1').first().text());
  const ref = ((val(lines, 'DFSA Reference Number', 'Reference number').match(/I\d{5,7}/i)) || [lines.find(l => REF.I.test(l)) || ''])[0];
  const starts = lines.map((l, i) => norm(l) === 'individual type' ? i : -1).filter(i => i >= 0);
  const firmStart = lines.findIndex(l => REF.F.test(l));
  const blocks = starts.map((s, k) => {
    const end = Math.min(starts[k + 1] ?? lines.length, firmStart > s ? firmStart - 1 : lines.length);
    return {
      status: field(lines, ['Individual type'], s, end).value,
      functions: field(lines, ['Functions'], s, end).value.split(/\s*,\s*/).filter(Boolean),
      from: field(lines, ['Effective Date'], s, end).value, to: (v => DATE.test(v) ? v : '')(field(lines, ['Withdrawal Date'], s, end).value),
    };
  });
  // firm rows
  const firms = [];
  for (const t of tables($)) {
    const i = t.cells.findIndex(c => REF.F.test(c.text)); if (i < 0) continue;
    const date = t.cells.slice(i + 1).find(c => DATE.test(c.text));
    firms.push({ firmRef: t.cells[i].text.toUpperCase(), firmName: (t.cells[i - 1] || {}).text || '', firmType: (t.cells[i + 1] && !DATE.test(t.cells[i + 1].text) ? t.cells[i + 1].text : ''), dateWithdrawn: date ? date.text : '' });
  }
  if (!firms.length) for (let i = 0; i < lines.length; i++) if (REF.F.test(lines[i])) {
    const next = lines.slice(i + 1, i + 4); const d = next.find(l => DATE.test(l));
    firms.push({ firmRef: lines[i].toUpperCase(), firmName: lines[i - 1] || '', firmType: next[0] && !DATE.test(next[0]) && !REF.F.test(next[0]) ? next[0] : '', dateWithdrawn: d || '' });
  }
  let roles;
  if (blocks.length && blocks.length === firms.length) roles = firms.map((f, k) => ({ ...f, functions: blocks[k].functions, status: blocks[k].status, from: blocks[k].from, to: blocks[k].to || f.dateWithdrawn }));
  else roles = firms.map(f => {
    const wd = !!f.dateWithdrawn;
    const pool = blocks.filter(b => /withdrawn/i.test(b.status) === wd); const use = pool.length ? pool : blocks;
    const fns = [...new Set(use.flatMap(b => b.functions))];
    return { ...f, functions: fns, functionsApprox: blocks.length > 1, status: wd ? 'Authorised Individuals (Withdrawn)' : (use[0] || {}).status || '', from: (use[0] || {}).from || '', to: f.dateWithdrawn || (use[0] || {}).to || '' };
  });
  const status = blocks.some(b => !/withdrawn/i.test(b.status)) ? 'Authorised Individuals' : (blocks.length ? 'Authorised Individuals (Withdrawn)' : '');
  return { kind: 'individual', ref: (ref || '').toUpperCase(), name, url, status, roles };
}


function parseIndividualLive($, url) {
  const rows = rowsIn($, '#individuals');
  const head = {}; const blocks = [];
  for (const r of rows) {
    const kv = {}; for (const c of r.cols) { const x = cellKV(c); if (x) kv[x.label] = x.values.join(' ') }
    if (kv['firm name'] != null || (r.href && /\/public-register\/firms\//.test(r.href))) {
      blocks.push({ firmName: kv['firm name'] || '', firmSlug: (r.href.match(/firms\/([^/?#]+)/) || [])[1] || '', status: kv['individual type'] || '', functions: (kv['functions'] || '').split(/\s*,\s*/).filter(Boolean), from: kv['effective date'] || '', to: DATE.test(kv['withdrawal date'] || '') ? kv['withdrawal date'] : '' });
    } else Object.assign(head, kv);
  }
  const firms = [];
  for (const r of rowsIn($, '#firms')) {
    const cols = r.cols.map(cellValue); const i = cols.findIndex(c => REF.F.test(c)); if (i < 0) continue;
    firms.push({ firmRef: cols[i].toUpperCase(), firmName: cols[i - 1] || '', firmType: cols[i + 1] && !DATE.test(cols[i + 1]) ? cols[i + 1] : '', dateWithdrawn: cols.slice(i + 1).find(c => DATE.test(c)) || '' });
  }
  const byName = new Map(firms.map(f => [nameKey(f.firmName), f]));
  const used = new Set(); const roles = [];
  for (const b of blocks) {
    const f = byName.get(nameKey(b.firmName)) || firms.find(x => b.firmName && nameKey(x.firmName).startsWith(nameKey(b.firmName).slice(0, 12)));
    if (f) used.add(f.firmRef);
    roles.push({ firmRef: f ? f.firmRef : '', firmName: b.firmName || (f && f.firmName) || '', firmSlug: b.firmSlug, functions: b.functions, status: b.status || (f && f.dateWithdrawn ? 'Authorised Individuals (Withdrawn)' : ''), from: b.from, to: b.to || (f ? f.dateWithdrawn : '') });
  }
  for (const f of firms) if (!used.has(f.firmRef)) roles.push({ ...f, functions: [], status: f.dateWithdrawn ? 'Authorised Individuals (Withdrawn)' : 'Authorised Individuals', from: '', to: f.dateWithdrawn });
  const status = blocks.some(b => !/withdrawn/i.test(b.status)) ? 'Authorised Individuals' : (blocks.length ? 'Authorised Individuals (Withdrawn)' : '');
  return { kind: 'individual', url, name: head['name'] || clean($('h1').first().text()), ref: ((head['dfsa reference number'] || head['reference number'] || '').match(/I\d{5,7}/i) || [''])[0].toUpperCase(), status, roles };
}

/* ---------------- fund (domestic / sub-fund) ---------------- */
export function parseFund(html, url) {
  const $ = load(html);
  if ($('.tab-pane .table-row').length) return parseFundLive($, url);
  const lines = pageLines(load(html));
  const name = val(lines, 'Name', 'Fund Name') || clean($('h1').first().text());
  const ref = ((val(lines, 'DFSA Reference Number', 'Reference number').match(/C\d{5,7}[A-Z]{0,2}/i)) || [lines.find(l => REF.C.test(l)) || ''])[0].toUpperCase();
  const statusLine = val(lines, 'Status') || lines.find(l => /\((active|withdrawn|inactive)\)/i.test(l)) || '';
  const typeText = val(lines, 'Fund Type', 'Type of Fund', 'Type') || (/sub fund/i.test(statusLine) ? 'Sub Fund' : '');
  const catText = val(lines, 'Fund Category', 'Category') || lines.find(l => /^(public|exempt|qualified investor) fund$/i.test(l)) || '';
  // umbrella / sub-fund tables: rows with C refs other than this fund
  const related = [];
  for (const t of tables($)) { const c = t.cells.find(x => REF.C.test(x.text)); if (c && c.text.toUpperCase() !== ref) related.push({ ref: c.text.toUpperCase(), name: (t.cells[t.cells.indexOf(c) - 1] || {}).text || '', type: t.cells.map(x => x.text).find(x => /fund/i.test(x) && !REF.C.test(x)) || '' }) }
  if (!related.length) for (let i = 0; i < lines.length; i++) if (REF.C.test(lines[i]) && lines[i].toUpperCase() !== ref) related.push({ ref: lines[i].toUpperCase(), name: lines[i - 1] || '', type: lines[i + 1] || '' });
  const isSub = /sub fund/i.test(typeText + ' ' + statusLine) || /sub_funds/i.test(url);
  const managerName = val(lines, 'Fund Manager');
  const managerRef = (lines.slice(Math.max(0, field(lines, ['Fund Manager']).index)).find(l => REF.F.test(l)) || '');
  return {
    kind: 'fund', ref, name, url, fundType: isSub ? 'Sub Fund' : (typeText || 'Registered Fund'), category: catText,
    managerName, managerRef: field(lines, ['Fund Manager']).index >= 0 ? managerRef : '', address: val(lines, 'Address', 'Fund Registered Office Address'),
    registeredOn: val(lines, 'Date of Registration', 'Start Date'), status: statusLine,
    parentRef: isSub ? (related.find(r => !/sub/i.test(r.type)) || related[0] || {}).ref || '' : '', parentName: isSub ? (related[0] || {}).name || '' : '',
    subFunds: isSub ? [] : related.filter(r => /sub/i.test(r.type) || /^C\d+[A-Z]+$/i.test(r.ref)).map(r => ({ ref: r.ref, name: r.name })),
  };
}


function parseFundLive($, url) {
  const panes = $('.tab-pane').toArray();
  const det = panes.find(p => rowsIn($, p).some(r => r.cols.some(c => { const k = cellKV(c); return k && (k.label === 'name' || k.label === 'fund name') }))) || panes[0];
  const f = paneFields($, det);
  const ref = ((one(f, 'DFSA Reference Number', 'Reference Number').match(/C\d{5,7}[A-Z]{0,2}/i)) || [''])[0].toUpperCase();
  const status = one(f, 'Status');
  const isSub = /sub fund/i.test(status) || /sub_funds/i.test(url) || /^C\d+[A-Z]+$/.test(ref);
  const mgr = one(f, 'Fund Manager'); const mm = mgr.match(/^(.*?)\s*[-–]\s*(F\d{5,7})\s*$/i);
  const related = [];
  for (const p of panes) if (p !== det) for (const r of rowsIn($, p)) { const cols = r.cols.map(cellValue); const i = cols.findIndex(c => REF.C.test(c)); if (i >= 0 && cols[i].toUpperCase() !== ref) related.push({ ref: cols[i].toUpperCase(), name: cols[i - 1] || '', type: cols[i + 1] || '' }) }
  const parent = isSub ? (related.find(r => !/sub/i.test(r.type)) || related[0]) : null;
  return {
    kind: 'fund', url, ref, name: one(f, 'Name', 'Fund Name') || clean($('h1').first().text()),
    fundType: isSub ? 'Sub Fund' : 'Registered Fund', category: one(f, 'Fund Type'), legalStatus: one(f, 'Legal Status'),
    managerName: mm ? mm[1] : mgr, managerRef: mm ? mm[2].toUpperCase() : '', appointedAgent: one(f, 'Appointed Agent'),
    address: one(f, 'Address'), registeredOn: one(f, 'Date of Registration', 'Date of Incorporation'), status: status || 'Active', domicile: one(f, 'Jurisdiction') || 'DIFC',
    parentRef: parent ? parent.ref : '', parentName: parent ? parent.name : '',
    subFunds: isSub ? [] : related.map(r => ({ ref: r.ref, name: r.name })),
  };
}

/* ---------------- passported fund ---------------- */
export function parsePassportedFund(html, url) {
  const $c = load(html); const cf = $c('.table-row').length ? paneFields($c, 'body') : null;
  const lines = pageLines(load(html));
  const val = (ls, ...labels) => (cf && one(cf, ...labels)) || field(ls, labels).value;
  let name = val(lines, 'Fund Name', 'Name'); let parentRef = '', parentName = '';
  const m = name.match(/^(.*?)\s*\[?\s*is a sub fund of\s+(.+?)\s*\((C\d{5,7}[A-Z]{0,2})\)\s*\]?$/i);
  if (m) { name = m[1].trim(); parentName = m[2].trim(); parentRef = m[3].toUpperCase() }
  const ref = ((val(lines, 'DFSA Reference Number', 'Reference number').match(/C\d{5,7}[A-Z]{0,2}/i)) || [''])[0].toUpperCase();
  const sourceId = (url.match(/passport-funds\/([^/?#]+)/i) || [])[1] || '';
  const regulator = val(lines, 'Fund Manager Regulator');
  return {
    kind: 'passported_fund', ref, sourceId, name, url, parentRef, parentName,
    address: val(lines, 'Fund Registered Office Address'), registeredOn: val(lines, 'Date of Registration'),
    passportedTo: val(lines, 'Jurisdictions Passported to').split(/\s*[,;]\s*/).filter(Boolean),
    managerName: val(lines, 'Fund Manager'), managerAddress: val(lines, 'Fund Manager Address', 'Fund Manager and Registered Office Address'), managerRegulator: regulator,
    appointedAgent: val(lines, 'Appointed Agent'), publicPrivate: val(lines, 'Private/Public Fund'), status: val(lines, 'Status'),
    domicile: val(lines, 'Fund Domicile', 'Domicile') || (ref ? 'DIFC' : (regulator && !/dfsa/i.test(regulator) ? regulator : '')), domestic: !!ref,
  };
}

/* ---------------- listings (discovery + prohibited list) ---------------- */
export function parseListing(html, pageUrl) {
  const $ = load(html);
  const links = new Set();
  $('a[href]').each((_, a) => { const h = abs($(a).attr('href'), pageUrl); if (!h) return; const p = new URL(h).pathname; if (Object.values(PROFILE_PATTERNS).some(re => re.test(p))) links.add(h.split('#')[0]) });
  const base = new URL(pageUrl);
  const pages = new Set();
  $('a[href]').each((_, a) => { const h = abs($(a).attr('href'), pageUrl); if (!h) return; const u = new URL(h); if (u.pathname.replace(/\/$/, '') === base.pathname.replace(/\/$/, '') && u.search && /pag|page|^\?p=|start|offset/i.test(u.search)) pages.add(u.href.split('#')[0]) });
  const lines = pageLines(load(html));
  const total = (lines.join(' ').match(/(\d[\d,]*)\s+(?:firms|individuals|funds|prohibited)[^.]*?found/i) || [])[1];
  // "Name: … / Reference number: … / Fund Type: …" entries
  const entries = []; let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const k = norm(lines[i]); const v = lines[i + 1] || '';
    if (k === 'name') { if (cur) entries.push(cur); cur = { name: v } ; i++; continue }
    if (cur && KNOWN_LABELS.has(k)) { cur[k] = v; i++ }
  }
  if (cur) entries.push(cur);
  const rows = rowsIn($, 'body').map(r => ({ url: r.href ? abs(r.href, pageUrl).split('#')[0] : '', cols: r.cols.map(cellValue) })).filter(r => r.cols.length);
  return { links: [...links], pages: [...pages], total: total ? +total.replace(/,/g, '') : null, entries, rows };
}

export function parseProhibited(html, pageUrl) {
  const $ = load(html); const out = [];
  const live = rowsIn($, 'body').filter(r => r.cols.length >= 3 && r.cols.map(cellValue).some(c => /^\d{2}-\d{2}-\d{4}$/.test(c)));
  for (const r of live) {
    const cols = r.cols.map(cellValue);
    const date = cols.find(c => /^\d{2}-\d{2}-\d{4}$/.test(c)) || '';
    const stat = cols.find(c => /^(ongoing|past)\*?$/i.test(c.replace(/\s+/g, ''))) || '';
    const name = cols.find(c => c !== date && c !== stat) || '';
    if (!name) continue;
    const pending = /\*/.test(name + stat);
    out.push({ kind: 'prohibited', name: name.replace(/\*/g, '').trim(), date, pendingReview: pending, status: /past/i.test(stat) ? 'Past restriction / prohibition' : 'Ongoing restriction / prohibition', restriction: 'Prohibited or restricted by the DFSA (see decision notice)', url: r.href ? abs(r.href, pageUrl) : pageUrl, decisionRef: r.href ? decodeURIComponent(r.href.split('/').pop()).replace(/\.pdf$/i, '') : '' });
  }
  if (out.length || $('.table-row').length) return out; // live grid present (possibly an empty last page): never fall back to text parsing
  for (const t of tables($)) {
    const texts = t.cells.map(c => c.text); if (!texts[0] || /^name$/i.test(texts[0])) continue;
    const date = texts.find(x => DATE.test(x)) || '';
    const link = t.cells.find(c => c.href);
    out.push({ kind: 'prohibited', name: texts[0].replace(/\*$/, ''), pendingReview: /\*/.test(texts.join(' ')), status: texts.find(x => /prohibit|restrict/i.test(x)) || 'Prohibited', restriction: texts.slice(1).filter(x => x !== date && x.length > 12).join('; '), date, url: link ? abs(link.href, pageUrl) : pageUrl, decisionRef: link ? clean(link.text) : '' });
  }
  if (!out.length) {
    const { entries } = parseListing(html, pageUrl);
    for (const e of entries) out.push({ kind: 'prohibited', name: clean(e.name).replace(/\*$/, ''), pendingReview: /\*/.test(e.name), status: e.type || e.restriction || 'Prohibited', restriction: e.restriction || e.type || '', date: e.date || '', url: pageUrl, individualRef: (e['reference number'] || '').match(/I\d{5,7}/i)?.[0] || '' });
  }
  return out;
}
