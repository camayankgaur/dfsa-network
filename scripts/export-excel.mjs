#!/usr/bin/env node
// Builds an Excel workbook from a dfsa-graph.json (DFSA, DIFC or both registers).
//   node scripts/export-excel.mjs [--register dfsa|difc|both] [input.json] [output.xlsx]
// Defaults: --register both, the published combined graph (docs/data, else public/data, else the
// sample) → docs/data/<register>-register.xlsx. DIFC records in data/difc/ are merged in first.
// scripts/build.mjs calls writeWorkbook() so the site always ships all three workbooks.
import ExcelJS from 'exceljs';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
import N, { DIFC } from './lib/normalize.mjs';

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

const REG_TITLE = { dfsa: 'DFSA Public Register', difc: 'DIFC Public Register', both: 'DFSA and DIFC Public Registers' };
export function buildWorkbook(g, { register = 'dfsa' } = {}) {
  register = String(register).toLowerCase(); if (!REG_TITLE[register]) throw new Error('register must be dfsa, difc or both');
  const withDfsa = register !== 'difc', withDifc = register !== 'dfsa';
  const N = new Map(g.nodes.map(n => [n.id, n]));
  const isD = id => /^difc_/.test((N.get(id) || {}).type || '');
  const nm = id => (N.get(id) || {}).name || id;
  // keep only the edges whose ends belong to the chosen register(s)
  const E = g.edges.filter(e => register === 'both' || (register === 'dfsa' ? !isD(e.source) && !isD(e.target) : isD(e.source) && isD(e.target) || (e.type === 'DIFC_ROLE' && isD(e.target))));
  const roles = E.filter(e => e.type === 'HOLDS_ROLE_AT');
  const byInd = new Map(), byFirm = new Map();
  for (const e of roles) { (byInd.get(e.source) || byInd.set(e.source, []).get(e.source)).push(e); (byFirm.get(e.target) || byFirm.set(e.target, []).get(e.target)).push(e) }
  const out = (id, type) => E.filter(e => e.type === type && e.source === id);
  const inn = (id, type) => E.filter(e => e.type === type && e.target === id);
  const url = n => n && n.url && /^https:\/\//.test(n.url) && !n.urlGuessed && !g.sample ? n.url : null;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DFSA Network Explorer'; wb.created = new Date(); wb.title = REG_TITLE[register] + ' extract';

  /* ---- About ---- */
  const firms = g.nodes.filter(n => n.type === 'firm'), inds = g.nodes.filter(n => n.type === 'individual');
  const funds = g.nodes.filter(n => n.type === 'fund'), pro = g.nodes.filter(n => n.type === 'prohibited'), notices = g.nodes.filter(n => n.type === 'notice');
  const dEnt = g.nodes.filter(n => n.type === 'difc_entity'), dPer = g.nodes.filter(n => n.type === 'difc_person');
  const dRoles = E.filter(e => e.type === 'DIFC_ROLE');
  const about = wb.addWorksheet('About', { properties: { tabColor: { argb: MINT } } });
  about.columns = [{ width: 34 }, { width: 90 }];
  const a = (k, v, bold) => { const r = about.addRow([k, v]); if (bold) r.font = { bold: true, size: 14 }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; return r };
  a(REG_TITLE[register] + ' — network extract', '', true);
  if (withDfsa) { a('DFSA source', g.source || 'https://www.dfsa.ae/public-register/'); a('DFSA data updated (UTC)', g.lastUpdated || '') }
  if (withDifc) { a('DIFC source', g.difcSource || 'https://www.difc.com/business/public-register'); a('DIFC records', dEnt.length ? `${dEnt.length} entities${g.difcUpdated ? ', last added ' + g.difcUpdated : ''} — only the entities captured or imported into this project (not the full DIFC register)` : 'None yet — add DIFC records to data/difc/ (see README)') }
  a('Workbook generated (UTC)', new Date().toISOString());
  if (g.sample) a('SAMPLE DATA', 'Every entity in this workbook is fictitious and for demonstration only.').font = { bold: true, color: { argb: 'FFC62828' } };
  a('Notice', `Taken from public register information for research and visualisation. Not an official record — verify each entry on ${[withDfsa ? 'dfsa.ae' : '', withDifc ? 'difc.com' : ''].filter(Boolean).join(' / ')} before relying on it. Sheets marked "derived" are inferred (shared officers by reference number or name, shared addresses by normalised text, cross-register links by exact normalised name) and can be wrong.`);
  about.addRow([]);
  a('Sheet', 'What it holds').font = { bold: true };
  for (const [k, v] of [
    ...(withDfsa ? [
      ['Firms', `${firms.filter(f => !f.external).length} register firms + ${firms.filter(f => f.external).length} external entities named on the register (fund managers, agents)`],
      ['Individuals', `${inds.length} Authorised Individuals with current / historical firm counts and functions`],
      ['Roles', `${roles.length} individual ↔ firm roles with functions and dates (one row per role)`],
      ['Funds', `${funds.length} domestic, sub- and passported funds with manager, agent and umbrella`],
      ['Prohibited-Restricted', `${pro.length} prohibited / restricted individuals with decision-notice links`],
      ['Notices', `${notices.length} regulatory actions, waivers and modifications linked to firms`],
      ['Bridges', 'Individuals holding roles at two or more firms, most connected first'],
      ['Shared officers (derived)', 'Firm pairs that share at least one Authorised Individual'],
      ['Shared address (derived)', 'Firm pairs with the same normalised registered address'],
    ] : []),
    ...(withDifc ? [
      ['DIFC Entities', `${dEnt.length} DIFC-registered entities: status, licence, legal structure, activities, officers`],
      ['DIFC Officers', `${dRoles.length} officer / shareholder ↔ entity rows (directors, secretaries, shareholders, former officers)`],
      ['DIFC Bridges', 'People and companies named on two or more DIFC entities (matched by name)'],
      ['DIFC Shared (derived)', 'DIFC entity pairs sharing an officer / shareholder, or the same registered address'],
    ] : []),
    ...(register === 'both' ? [['DFSA-DIFC Links', 'DIFC entities matched to DFSA firms (exact normalised name), likely-same people, and DFSA firms named as DIFC officers / shareholders']] : []),
  ]) a(k, v);
  about.getColumn(1).font = { bold: true };
  if (!withDfsa) return difcSheets(wb, g, N, E, register);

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
  ], E.filter(e => e.basis === 'shared officers' && !isD(e.source) && !isD(e.target)).sort((a, b) => (b.current || 0) - (a.current || 0) || b.count - a.count).map(e => ({ ar: (N.get(e.source) || {}).ref, an: nm(e.source), br: (N.get(e.target) || {}).ref, bn: nm(e.target), n: e.count, c: e.current || 0, via: join_((e.via || []).map(nm)) })),
  { tab: 'FF7B4FD0' });
  addSheet(wb, 'Shared address (derived)', [
    { header: 'Firm A ref', key: 'ar', width: 11 }, { header: 'Firm A', key: 'an', width: 40 }, { header: 'Firm B ref', key: 'br', width: 11 }, { header: 'Firm B', key: 'bn', width: 40 }, { header: 'Address', key: 'addr', width: 70 },
  ], E.filter(e => e.type === 'SHARED_ADDRESS' && !isD(e.source) && !isD(e.target)).map(e => ({ ar: (N.get(e.source) || {}).ref, an: nm(e.source), br: (N.get(e.target) || {}).ref, bn: nm(e.target), addr: (N.get(e.source) || {}).address })),
  { tab: 'FFF0A500' });
  if (withDifc) difcSheets(wb, g, N, E, register);
  return wb;
}

/* ---------------- DIFC sheets ---------------- */
const DIFC_RED = 'FFB0365F';
function difcSheets(wb, g, N, E, register) {
  const nm = id => (N.get(id) || {}).name || id;
  const ref = id => { const n = N.get(id) || {}; return n.type === 'difc_entity' ? (n.regNo || '') : n.ref || '' };
  const reg = id => { const n = N.get(id) || {}; return /^difc_/.test(n.type) ? 'DIFC' : 'DFSA' };
  const url = n => n && n.url && /^https:\/\//.test(n.url) && !n.urlGuessed && !g.sample ? n.url : null;
  const ents = g.nodes.filter(n => n.type === 'difc_entity');
  const dRoles = E.filter(e => e.type === 'DIFC_ROLE');
  const byEnt = new Map(), byPer = new Map();
  for (const e of dRoles) { (byEnt.get(e.target) || byEnt.set(e.target, []).get(e.target)).push(e); (byPer.get(e.source) || byPer.set(e.source, []).get(e.source)).push(e) }
  const sameEnt = new Map(E.filter(e => e.type === 'SAME_ENTITY').map(e => [e.source, e.target]));
  const names = (rs, f) => [...new Set(rs.filter(f).map(e => nm(e.source)))].join('; ');
  const cur = e => e.status !== 'former';
  const has = (e, r) => (e.roles || []).includes(r);

  addSheet(wb, 'DIFC Entities', [
    { header: 'Registered no.', key: 'reg', width: 12, num: true }, { header: 'Name', key: 'name', width: 44 }, { header: 'Trading name', key: 'trading', width: 26 },
    { header: 'Status', key: 'status', width: 18 }, { header: 'Category', key: 'cat', width: 17 }, { header: 'Type of licence', key: 'lic', width: 15 },
    { header: 'Legal structure', key: 'legal', width: 26 }, { header: 'Registered', key: 'regd', width: 13, date: true }, { header: 'Dissolved', key: 'diss', width: 13, date: true },
    { header: 'Licence validity', key: 'valid', width: 13, date: true }, { header: 'Financial year end', key: 'fye', width: 14 }, { header: 'Incorporated in', key: 'inc', width: 14 },
    { header: 'Address', key: 'addr', width: 50 }, { header: 'Activities', key: 'act', width: 55 },
    { header: 'Directors (current)', key: 'dir', width: 50 }, { header: 'Shareholders (current)', key: 'sh', width: 44 }, { header: 'Secretary', key: 'sec', width: 30 },
    { header: 'Other officers', key: 'oth', width: 36 }, { header: 'Former officers', key: 'fmr', width: 44 }, { header: 'Former names', key: 'fnames', width: 30 },
    { header: 'DFSA firm (matched)', key: 'dfsa', width: 34 }, { header: 'DFSA ref', key: 'dref', width: 11 }, { header: 'Full detail captured', key: 'det', width: 10 },
    { header: 'Register entry', key: 'url', width: 16, link: true },
  ], ents.sort((a, b) => (+a.regNo || 1e9) - (+b.regNo || 1e9)).map(n => {
    const rs = byEnt.get(n.id) || [], m = sameEnt.get(n.id);
    return { reg: n.regNo ? +n.regNo : null, name: n.name, trading: n.tradingName, status: n.status, cat: n.category, lic: n.licenseType, legal: n.legalStructure,
      regd: d(n.registeredOn), diss: d(n.dissolvedOn), valid: d(n.licenseValidity), fye: n.financialYearEnd, inc: n.incorporatedIn, addr: n.address, act: join_(n.activities),
      dir: names(rs, e => cur(e) && has(e, 'Director')), sh: names(rs, e => cur(e) && has(e, 'Shareholder')), sec: names(rs, e => cur(e) && has(e, 'Secretary')),
      oth: [...new Set(rs.filter(e => cur(e) && !(e.roles || []).some(r => ['Director', 'Shareholder', 'Secretary'].includes(r))).map(e => `${nm(e.source)} (${(e.roles || []).join(', ')})`))].join('; '),
      fmr: rs.filter(e => !cur(e)).map(e => `${nm(e.source)} (${(e.roles || []).join(', ')}${e.to ? ' until ' + e.to : ''})`).join('; '), fnames: join_(n.formerNames),
      dfsa: m && register === 'both' ? nm(m) : '', dref: m && register === 'both' ? (N.get(m) || {}).ref || '' : '', det: n.detail ? 'Yes' : 'Listing only', url: url(n), urlText: 'difc.com ↗' };
  }), { freezeCols: 2, tab: DIFC_RED, rowFill: r => !/^active$/i.test(r.status || '') ? GREY : null });

  addSheet(wb, 'DIFC Officers', [
    { header: 'Officer / holder', key: 'pn', width: 36 }, { header: 'Kind', key: 'kind', width: 16 }, { header: 'Role(s)', key: 'role', width: 22 },
    { header: 'Status', key: 'status', width: 10 }, { header: 'Until', key: 'to', width: 13, date: true },
    { header: 'Entity reg. no.', key: 'reg', width: 12, num: true }, { header: 'Entity', key: 'en', width: 42 }, { header: 'Entity status', key: 'es', width: 16 },
    { header: 'Holder register ref', key: 'href', width: 14 },
  ], dRoles.map(e => { const p = N.get(e.source) || {}, en = N.get(e.target) || {};
    return { pn: p.name, kind: p.type === 'firm' ? 'DFSA firm' : p.type === 'difc_entity' ? 'DIFC entity' : p.corporate ? 'Company (other)' : 'Person', role: join_(e.roles, ', '), status: e.status === 'former' ? 'Former' : 'Current', to: d(e.to),
      reg: en.regNo ? +en.regNo : null, en: en.name, es: en.status, href: p.type === 'firm' ? p.ref || '' : p.type === 'difc_entity' ? '#' + p.regNo : '' } })
    .sort((a, b) => (a.status > b.status ? 1 : a.status < b.status ? -1 : 0) || String(a.en).localeCompare(String(b.en)) || String(a.pn).localeCompare(String(b.pn))),
  { freezeCols: 1, tab: 'FF8A5A6E', rowFill: r => r.status === 'Former' ? GREY : null });

  const bridges = [...byPer.entries()].map(([id, r]) => ({ id, all: new Set(r.map(e => e.target)), cur: new Set(r.filter(cur).map(e => e.target)) }))
    .filter(x => x.all.size >= 2).sort((a, b) => b.cur.size - a.cur.size || b.all.size - a.all.size);
  addSheet(wb, 'DIFC Bridges', [
    { header: 'Officer / holder', key: 'name', width: 36 }, { header: 'Kind', key: 'kind', width: 16 }, { header: 'Current entities', key: 'c', width: 12, num: true },
    { header: 'All entities', key: 'a', width: 10, num: true }, { header: 'Current entities (names)', key: 'cn', width: 70 }, { header: 'Former entities (names)', key: 'fn', width: 60 },
  ], bridges.map(x => { const p = N.get(x.id) || {}; return { name: p.name, kind: p.type === 'firm' ? 'DFSA firm' : p.type === 'difc_entity' ? 'DIFC entity' : p.corporate ? 'Company (other)' : 'Person', c: x.cur.size, a: x.all.size, cn: [...x.cur].map(nm).join('; '), fn: [...x.all].filter(f => !x.cur.has(f)).map(nm).join('; ') } }),
  { freezeCols: 1, tab: AMBER, rowFill: r => r.c >= 3 ? AMBER : null });

  addSheet(wb, 'DIFC Shared (derived)', [
    { header: 'Entity A reg.', key: 'ar', width: 11 }, { header: 'Entity A', key: 'an', width: 40 }, { header: 'Entity B reg.', key: 'br', width: 11 }, { header: 'Entity B', key: 'bn', width: 40 },
    { header: 'Basis', key: 'basis', width: 20 }, { header: 'Shared', key: 'n', width: 9, num: true }, { header: 'Of which current', key: 'c', width: 11, num: true }, { header: 'Via / address', key: 'via', width: 80 },
  ], E.filter(e => (e.basis === 'shared officers' || e.type === 'SHARED_ADDRESS') && (N.get(e.source) || {}).type === 'difc_entity' && (N.get(e.target) || {}).type === 'difc_entity')
    .sort((a, b) => (b.current || 0) - (a.current || 0) || (b.count || 0) - (a.count || 0))
    .map(e => ({ ar: ref(e.source), an: nm(e.source), br: ref(e.target), bn: nm(e.target), basis: e.type === 'SHARED_ADDRESS' ? 'same address' : 'shared officers / holders', n: e.count || null, c: e.type === 'SHARED_ADDRESS' ? null : e.current || 0, via: e.type === 'SHARED_ADDRESS' ? (N.get(e.source) || {}).address : join_((e.via || []).map(nm)) })),
  { tab: 'FF7B4FD0' });

  if (register === 'both') {
    const rows = [];
    for (const e of E) {
      const a = N.get(e.source) || {}, b = N.get(e.target) || {};
      if (e.type === 'SAME_ENTITY') rows.push({ link: 'Same entity', basis: e.basis === 'manual' ? 'manual (dfsa_ref)' : 'exact normalised name', dn: a.name, dr: a.regNo || '', fn: b.name, fr: b.ref || '', note: [a.status, b.status].filter(Boolean).join(' / ') });
      else if (e.type === 'SAME_PERSON') rows.push({ link: 'Likely same person', basis: 'same name, officer of the matched entity', dn: a.name, dr: '', fn: b.name, fr: b.ref || '', note: 'Verify — matched by name only' });
      else if (e.type === 'DIFC_ROLE' && a.type === 'firm') rows.push({ link: 'DFSA firm is DIFC ' + join_(e.roles, ', ').toLowerCase(), basis: 'named on DIFC register', dn: b.name, dr: b.regNo || '', fn: a.name, fr: a.ref || '', note: e.status === 'former' ? 'Former' : 'Current' });
      else if (e.type === 'SHARED_ADDRESS' && reg(e.source) !== reg(e.target)) { const [x, y] = a.type === 'difc_entity' ? [a, b] : [b, a]; rows.push({ link: 'Same registered address', basis: 'derived', dn: x.name, dr: x.regNo || '', fn: y.name, fr: y.ref || '', note: y.address }) }
    }
    addSheet(wb, 'DFSA-DIFC Links', [
      { header: 'Link', key: 'link', width: 30 }, { header: 'Basis', key: 'basis', width: 32 }, { header: 'DIFC side', key: 'dn', width: 42 }, { header: 'DIFC reg.', key: 'dr', width: 10 },
      { header: 'DFSA side', key: 'fn', width: 42 }, { header: 'DFSA ref', key: 'fr', width: 11 }, { header: 'Note', key: 'note', width: 50 },
    ], rows.sort((a, b) => a.link.localeCompare(b.link) || String(a.dn).localeCompare(String(b.dn))), { freezeCols: 1, tab: 'FF2F5FD0' });
  }
  return wb;
}

/* ---- inputs ---- */
export function readDifcRecords(dir) {
  if (!dir || !existsSync(dir)) return { records: [], files: [] };
  const files = readdirSync(dir).filter(f => /\.(json|csv|txt|tsv)$/i.test(f) && !/^readme/i.test(f)).sort();
  const recs = files.flatMap(f => DIFC.toRecords(readFileSync(join(dir, f), 'utf8')));
  return { records: DIFC.mergeAll(recs), files };
}
export function combinedGraph(graphFile, difcDir) {
  const g = JSON.parse(readFileSync(graphFile, 'utf8'));
  const { records, files } = readDifcRecords(difcDir);
  if (!records.length) return N.normalize(g);
  const stamps = records.map(r => r.capturedAt).filter(Boolean).sort();
  return N.normalize(g, { difc: records, replaceDifc: true, difcUpdated: stamps[stamps.length - 1] || new Date().toISOString().slice(0, 10), difcFiles: files });
}

// inFile: a graph file path, or an already-normalised graph object
export async function writeWorkbook(inFile, outFile, { register = 'dfsa', difcDir = null } = {}) {
  const g = typeof inFile === 'string' ? (difcDir ? combinedGraph(inFile, difcDir) : N.normalize(JSON.parse(readFileSync(inFile, 'utf8')))) : inFile;
  mkdirSync(dirname(outFile), { recursive: true });
  await buildWorkbook(g, { register }).xlsx.writeFile(outFile);
  return outFile;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2); let register = 'both';
  const ri = args.findIndex(a => a === '--register' || a.startsWith('--register='));
  if (ri >= 0) { register = args[ri].includes('=') ? args[ri].split('=')[1] : args[ri + 1]; args.splice(ri, args[ri].includes('=') ? 1 : 2) }
  register = String(register).toLowerCase();
  const live = join(root, 'public/data/dfsa-graph.json');
  const inFile = resolve(args[0] || (existsSync(live) ? live : join(root, 'public/data/dfsa-sample.json')));
  const outFile = resolve(args[1] || join(root, `docs/data/${register === 'both' ? 'dfsa-difc' : register}-register.xlsx`));
  writeWorkbook(inFile, outFile, { register, difcDir: args[0] ? null : join(root, 'data/difc') }).then(f => console.log('Wrote', f, `(${register})`)).catch(e => { console.error(e.message || e); process.exit(1) });
}
