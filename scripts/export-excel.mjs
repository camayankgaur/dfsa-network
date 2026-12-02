#!/usr/bin/env node
// Builds an Excel workbook from a dfsa-graph.json.
//   node scripts/export-excel.mjs [input.json] [output.xlsx]
// Defaults: public/data/dfsa-graph.json (or the sample) → docs/data/dfsa-register.xlsx
// scripts/build.mjs calls writeWorkbook() so the site always ships a current workbook.
import ExcelJS from 'exceljs';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import N from './lib/normalize.mjs';

const INK = 'FF111213', MINT = 'FFB8F5D0', GREY = 'FFF0F0EE', AMBER = 'FFFFF3D1', RED = 'FFFDECEA';
const d = s => { if (!s) return null; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null };
const join_ = (a, sep = '; ') => (a || []).filter(Boolean).join(sep);

function addSheet(wb, name, columns, rows, opts = {}) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, xSplit: opts.freezeCols || 0 }], properties: { tabColor: opts.tab ? { argb: opts.tab } : undefined } });
  ws.columns = columns.map(c => ({ header: c.header, key: c.key, width: c.width || 18, style: c.date ? { numFmt: 'dd-mmm-yyyy' } : c.num ? { numFmt: '#,##0' } : {} }));
  for (const r of rows) {
    const row = ws.addRow(Object.fromEntries(columns.map(c => [c.key, c.link ? (r[c.key] ? { text: r[c.key + 'Text'] || 'Open', hyperlink: r[c.key] } : null) : r[c.key] ?? null])));
    if (opts.rowFill) { const f = opts.rowFill(r); if (f) row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f } } }) }
  }
  const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.height = 22; h.alignment = { vertical: 'middle' };
  h.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } } });
  columns.forEach((c, i) => { if (c.link) ws.getColumn(i + 1).font = { color: { argb: 'FF2F5FD0' }, underline: true }; if (c.wrap) ws.getColumn(i + 1).alignment = { wrapText: true, vertical: 'top' } });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

export function buildWorkbook(g) {
  const N = new Map(g.nodes.map(n => [n.id, n]));
  const nm = id => (N.get(id) || {}).name || id;
  const E = g.edges;
  const roles = E.filter(e => e.type === 'HOLDS_ROLE_AT');
  const byInd = new Map(), byFirm = new Map();
  for (const e of roles) { (byInd.get(e.source) || byInd.set(e.source, []).get(e.source)).push(e); (byFirm.get(e.target) || byFirm.set(e.target, []).get(e.target)).push(e) }
  const out = (id, type) => E.filter(e => e.type === type && e.source === id);
  const inn = (id, type) => E.filter(e => e.type === type && e.target === id);
  const url = n => n && n.url && /^https:\/\//.test(n.url) && !n.urlGuessed && !g.sample ? n.url : null;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DFSA Network Explorer'; wb.created = new Date(); wb.title = 'DFSA Public Register extract';

  /* ---- About ---- */
  const firms = g.nodes.filter(n => n.type === 'firm'), inds = g.nodes.filter(n => n.type === 'individual');
  const funds = g.nodes.filter(n => n.type === 'fund'), pro = g.nodes.filter(n => n.type === 'prohibited'), notices = g.nodes.filter(n => n.type === 'notice');
  const about = wb.addWorksheet('About', { properties: { tabColor: { argb: MINT } } });
  about.columns = [{ width: 34 }, { width: 90 }];
  const a = (k, v, bold) => { const r = about.addRow([k, v]); if (bold) r.font = { bold: true, size: 14 }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; return r };
  a('DFSA Public Register — network extract', '', true);
  a('Source', g.source || 'https://www.dfsa.ae/public-register/');
  a('Dataset updated (UTC)', g.lastUpdated || '');
  a('Workbook generated (UTC)', new Date().toISOString());
  if (g.sample) a('SAMPLE DATA', 'Every entity in this workbook is fictitious and for demonstration only.').font = { bold: true, color: { argb: 'FFC62828' } };
  a('Notice', 'Taken from the public DFSA Register for research and visualisation. Not an official record — verify each entry on dfsa.ae before relying on it. Sheets marked "derived" are inferred (shared officers by reference number, shared addresses by normalised text) and can be wrong.');
  about.addRow([]);
  a('Sheet', 'What it holds').font = { bold: true };
  for (const [k, v] of [
    ['Firms', `${firms.filter(f => !f.external).length} register firms + ${firms.filter(f => f.external).length} external entities named on the register (fund managers, agents)`],
    ['Individuals', `${inds.length} Authorised Individuals with current / historical firm counts and functions`],
    ['Roles', `${roles.length} individual ↔ firm roles with functions and dates (one row per role)`],
    ['Funds', `${funds.length} domestic, sub- and passported funds with manager, agent and umbrella`],
    ['Prohibited-Restricted', `${pro.length} prohibited / restricted individuals with decision-notice links`],
    ['Notices', `${notices.length} regulatory actions, waivers and modifications linked to firms`],
    ['Bridges', 'Individuals holding roles at two or more firms, most connected first'],
    ['Shared officers (derived)', 'Firm pairs that share at least one Authorised Individual'],
    ['Shared address (derived)', 'Firm pairs with the same normalised registered address'],
  ]) a(k, v);
  about.getColumn(1).font = { bold: true };

  /* ---- Firms ---- */
  addSheet(wb, 'Firms', [
    { header: 'Reference', key: 'ref', width: 12 }, { header: 'Name', key: 'name', width: 44 }, { header: 'Trading name', key: 'trading', width: 24 },
    { header: 'Firm type', key: 'type', width: 26 }, { header: 'Status', key: 'status', width: 12 }, { header: 'Legal status', key: 'legal', width: 26 },
    { header: 'Licensed / registered', key: 'lic', width: 14, date: true }, { header: 'Address', key: 'addr', width: 50 },
    { header: 'Endorsements', key: 'end', width: 40, wrap: false }, { header: 'Financial services', key: 'act', width: 60 },
    { header: 'Current AIs', key: 'cur', width: 11, num: true }, { header: 'Withdrawn AIs', key: 'wd', width: 12, num: true },
    { header: 'Funds managed', key: 'fm', width: 12, num: true }, { header: 'Agent for funds', key: 'ag', width: 12, num: true },
    { header: 'Firms sharing officers', key: 'so', width: 14, num: true }, { header: 'Notices', key: 'nt', width: 9, num: true },
    { header: 'Register entry', key: 'url', width: 16, link: true },
  ], firms.sort((x, y) => (x.external - y.external) || String(x.ref || '~').localeCompare(String(y.ref || '~'))).map(f => {
    const r = byFirm.get(f.id) || [];
    return { ref: f.ref || '', name: f.name, trading: f.tradingName, type: f.firmType, status: f.status || (f.external ? '' : 'Active'), legal: f.legalStatus, lic: d(f.licensedOn), addr: f.address,
      end: join_(f.endorsements), act: join_(f.activities), cur: r.filter(e => e.status !== 'withdrawn').length, wd: r.filter(e => e.status === 'withdrawn').length,
      fm: out(f.id, 'MANAGES_FUND').length, ag: out(f.id, 'APPOINTED_AGENT').length,
      so: new Set(E.filter(e => e.basis === 'shared officers' && (e.source === f.id || e.target === f.id)).map(e => e.source === f.id ? e.target : e.source)).size,
      nt: E.filter(e => e.basis === 'notice' && e.source === f.id).length, url: url(f), urlText: 'dfsa.ae ↗' };
  }), { freezeCols: 2, tab: 'FF2F5FD0', rowFill: r => r.status === 'Withdrawn' ? GREY : null });

  /* ---- Individuals ---- */
  addSheet(wb, 'Individuals', [
    { header: 'Reference', key: 'ref', width: 12 }, { header: 'Name', key: 'name', width: 34 }, { header: 'Status', key: 'status', width: 12 },
    { header: 'Current firms', key: 'cf', width: 12, num: true }, { header: 'All firms', key: 'af', width: 10, num: true },
    { header: 'Current firm names', key: 'cfn', width: 60 }, { header: 'Current functions', key: 'fn', width: 50 },
    { header: 'Restriction', key: 'res', width: 16 }, { header: 'Register entry', key: 'url', width: 16, link: true },
  ], inds.sort((x, y) => String(x.ref).localeCompare(String(y.ref))).map(n => {
    const r = byInd.get(n.id) || [], cur = r.filter(e => e.status !== 'withdrawn');
    return { ref: n.ref, name: n.name, status: n.status, cf: new Set(cur.map(e => e.target)).size, af: new Set(r.map(e => e.target)).size,
      cfn: join_([...new Set(cur.map(e => nm(e.target)))]), fn: join_([...new Set(cur.flatMap(e => e.functions || []))], ', '), res: n.restriction || '', url: url(n), urlText: 'dfsa.ae ↗' };
  }), { freezeCols: 2, tab: 'FF3D4450', rowFill: r => r.res ? RED : r.status === 'Withdrawn' ? GREY : null });

  /* ---- Roles ---- */
  addSheet(wb, 'Roles', [
    { header: 'Individual ref', key: 'iref', width: 12 }, { header: 'Individual', key: 'iname', width: 32 }, { header: 'Firm ref', key: 'fref', width: 11 },
    { header: 'Firm', key: 'fname', width: 40 }, { header: 'Firm type', key: 'ftype', width: 22 }, { header: 'Functions', key: 'fn', width: 52 },
    { header: 'Status', key: 'status', width: 11 }, { header: 'From', key: 'from', width: 13, date: true }, { header: 'To', key: 'to', width: 13, date: true },
  ], roles.map(e => { const i = N.get(e.source) || {}, f = N.get(e.target) || {}; return { iref: i.ref || '', iname: i.name, fref: f.ref || '', fname: f.name, ftype: f.firmType, fn: join_(e.functions, ', '), status: e.status === 'withdrawn' ? 'Withdrawn' : 'Current', from: d(e.from), to: d(e.to) } })
    .sort((x, y) => (x.status > y.status ? 1 : x.status < y.status ? -1 : 0) || String(x.fname).localeCompare(String(y.fname)) || String(x.iname).localeCompare(String(y.iname))),
  { freezeCols: 2, tab: 'FF8C9096', rowFill: r => r.status === 'Withdrawn' ? GREY : null });

  /* ---- Funds ---- */
  addSheet(wb, 'Funds', [
    { header: 'Reference', key: 'ref', width: 12 }, { header: 'Name', key: 'name', width: 44 }, { header: 'Fund type', key: 'ft', width: 16 },
    { header: 'Category', key: 'cat', width: 22 }, { header: 'Passported', key: 'pp', width: 11 }, { header: 'Origin', key: 'org', width: 10 },
    { header: 'Domicile', key: 'dom', width: 10 }, { header: 'Passported to', key: 'pto', width: 14 }, { header: 'Public / private', key: 'pub', width: 13 },
    { header: 'Manager ref', key: 'mref', width: 11 }, { header: 'Fund manager', key: 'mgr', width: 40 }, { header: 'Appointed agent', key: 'agt', width: 34 },
    { header: 'Umbrella fund', key: 'umb', width: 34 }, { header: 'Sub-funds', key: 'subs', width: 10, num: true }, { header: 'Status', key: 'status', width: 22 },
    { header: 'Registered', key: 'reg', width: 13, date: true }, { header: 'Register entry', key: 'url', width: 16, link: true },
  ], funds.sort((x, y) => String(x.ref || '~' + x.name).localeCompare(String(y.ref || '~' + y.name))).map(f => {
    const m = inn(f.id, 'MANAGES_FUND')[0], ag = inn(f.id, 'APPOINTED_AGENT')[0], um = inn(f.id, 'HAS_SUB_FUND')[0];
    return { ref: f.ref || '', name: f.name, ft: f.fundType, cat: f.category, pp: f.passported ? 'Yes' : 'No', org: f.domestic === false ? 'Foreign' : 'Domestic', dom: f.domicile, pto: join_(f.passportedTo, ', '), pub: f.publicPrivate,
      mref: m ? (N.get(m.source) || {}).ref || '' : '', mgr: m ? nm(m.source) : '', agt: ag ? nm(ag.source) : '', umb: um ? nm(um.source) : '', subs: out(f.id, 'HAS_SUB_FUND').length, status: f.status, reg: d(f.registeredOn), url: url(f), urlText: 'dfsa.ae ↗' };
  }), { freezeCols: 2, tab: 'FF148A5F' });

  /* ---- Prohibited ---- */
  addSheet(wb, 'Prohibited-Restricted', [
    { header: 'Name', key: 'name', width: 40 }, { header: 'Status', key: 'status', width: 32 }, { header: 'Date', key: 'date', width: 13, date: true },
    { header: 'Pending FMT review', key: 'pend', width: 12 }, { header: 'Linked individual ref', key: 'iref', width: 14 }, { header: 'Decision notice', key: 'url', width: 20, link: true },
  ], pro.sort((x, y) => String(y.date).localeCompare(String(x.date))).map(p => {
    const l = E.find(e => e.source === p.id && e.basis === 'register reference');
    return { name: p.name, status: p.status, date: d(p.date), pend: p.pendingReview ? 'Yes' : '', iref: l ? (N.get(l.target) || {}).ref : '', url: !g.sample && p.url && /^https:/.test(p.url) ? p.url : null, urlText: 'Decision notice ↗' };
  }), { tab: 'FFC62828' });

  /* ---- Notices ---- */
  addSheet(wb, 'Notices', [
    { header: 'Firm ref', key: 'fref', width: 11 }, { header: 'Firm', key: 'firm', width: 40 }, { header: 'Title', key: 'title', width: 40 },
    { header: 'Kind', key: 'kind', width: 22 }, { header: 'Date', key: 'date', width: 13, date: true }, { header: 'Document', key: 'url', width: 16, link: true },
  ], E.filter(e => e.basis === 'notice').map(e => { const f = N.get(e.source) || {}, n = N.get(e.target) || {}; return { fref: f.ref, firm: f.name, title: n.name, kind: n.noticeKind, date: d(n.date), url: !g.sample && n.url && /^https:/.test(n.url) ? n.url : null, urlText: 'Open ↗' } }),
  { tab: 'FF8A6D1F' });

  /* ---- Bridges ---- */
  const bridges = [...byInd.entries()].map(([id, r]) => ({ id, r, firms: new Set(r.map(e => e.target)), cur: new Set(r.filter(e => e.status !== 'withdrawn').map(e => e.target)) }))
    .filter(x => x.firms.size >= 2).sort((a, b) => b.cur.size - a.cur.size || b.firms.size - a.firms.size);
  addSheet(wb, 'Bridges', [
    { header: 'Individual ref', key: 'ref', width: 12 }, { header: 'Individual', key: 'name', width: 34 }, { header: 'Current firms', key: 'c', width: 12, num: true },
    { header: 'All firms', key: 'a', width: 10, num: true }, { header: 'Current firms (names)', key: 'cn', width: 70 }, { header: 'Former firms (names)', key: 'fn', width: 70 },
  ], bridges.map(x => ({ ref: (N.get(x.id) || {}).ref, name: nm(x.id), c: x.cur.size, a: x.firms.size, cn: join_([...x.cur].map(nm)), fn: join_([...x.firms].filter(f => !x.cur.has(f)).map(nm)) })),
  { freezeCols: 2, tab: AMBER, rowFill: r => r.c >= 3 ? AMBER : null });

  /* ---- Derived ---- */
  addSheet(wb, 'Shared officers (derived)', [
    { header: 'Firm A ref', key: 'ar', width: 11 }, { header: 'Firm A', key: 'an', width: 40 }, { header: 'Firm B ref', key: 'br', width: 11 }, { header: 'Firm B', key: 'bn', width: 40 },
    { header: 'Shared officers', key: 'n', width: 12, num: true }, { header: 'Of which current', key: 'c', width: 12, num: true }, { header: 'Via (first 12)', key: 'via', width: 80 },
  ], E.filter(e => e.basis === 'shared officers').sort((a, b) => (b.current || 0) - (a.current || 0) || b.count - a.count).map(e => ({ ar: (N.get(e.source) || {}).ref, an: nm(e.source), br: (N.get(e.target) || {}).ref, bn: nm(e.target), n: e.count, c: e.current || 0, via: join_((e.via || []).map(nm)) })),
  { tab: 'FF7B4FD0' });
  addSheet(wb, 'Shared address (derived)', [
    { header: 'Firm A ref', key: 'ar', width: 11 }, { header: 'Firm A', key: 'an', width: 40 }, { header: 'Firm B ref', key: 'br', width: 11 }, { header: 'Firm B', key: 'bn', width: 40 }, { header: 'Address', key: 'addr', width: 70 },
  ], E.filter(e => e.type === 'SHARED_ADDRESS').map(e => ({ ar: (N.get(e.source) || {}).ref, an: nm(e.source), br: (N.get(e.target) || {}).ref, bn: nm(e.target), addr: (N.get(e.source) || {}).address })),
  { tab: 'FFF0A500' });
  return wb;
}

export async function writeWorkbook(inFile, outFile) {
  const g = N.normalize(JSON.parse(readFileSync(inFile, 'utf8')));
  mkdirSync(dirname(outFile), { recursive: true });
  await buildWorkbook(g).xlsx.writeFile(outFile);
  return outFile;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const live = join(root, 'public/data/dfsa-graph.json');
  const inFile = resolve(process.argv[2] || (existsSync(live) ? live : join(root, 'public/data/dfsa-sample.json')));
  const outFile = resolve(process.argv[3] || join(root, 'docs/data/dfsa-register.xlsx'));
  writeWorkbook(inFile, outFile).then(f => console.log('Wrote', f)).catch(e => { console.error(e); process.exit(1) });
}
