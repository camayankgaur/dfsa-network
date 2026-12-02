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
const abs = (href, base) => { try { return new URL(href, base).href } catch { return '' } };

/* ---------------- firm ---------------- */
export function parseFirm(html, url) {
  const $ = load(html); const lines = pageLines(load(html));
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
    const t = clean($(a).text()), h = $(a).attr('href') || '';
    if (!t || t.length > 200) return;
    if (/waiver|modification|decision notice|regulatory action|enforcement|enforceable undertaking|fine|censure|restriction/i.test(t + ' ' + h) && !/\/public-register\/?$/.test(h)) {
      const kind = /waiver/i.test(t + h) ? 'Waiver Notice' : /modification/i.test(t + h) ? 'Modification Notice' : 'Regulatory Action';
      rec.notices.push({ title: t, url: abs(h, url), kind });
    }
  });
  return rec;
}

/* ---------------- individual ---------------- */
export function parseIndividual(html, url) {
  const $ = load(html); const lines = pageLines(load(html));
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

/* ---------------- fund (domestic / sub-fund) ---------------- */
export function parseFund(html, url) {
  const $ = load(html); const lines = pageLines(load(html));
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

/* ---------------- passported fund ---------------- */
export function parsePassportedFund(html, url) {
  const lines = pageLines(load(html));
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
  return { links: [...links], pages: [...pages], total: total ? +total.replace(/,/g, '') : null, entries };
}

export function parseProhibited(html, pageUrl) {
  const $ = load(html); const out = [];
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
