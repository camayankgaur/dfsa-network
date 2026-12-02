/* DFSA Network Explorer — interactive register graph (DFSA and DIFC public registers).
   Loads data/dfsa-graph.json (falls back to data/dfsa-sample.json), lets you search & seed
   entities, explode them into their register relationships, filter roles, highlight
   bridge nodes and trace shortest paths. Shows the DFSA register, the DIFC register, or both
   combined with their cross-register links. No build step, no dependencies. */
{
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mk = (t, a = {}) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e };
const Nz = window.DFSANormalize;
const REGISTER = 'https://www.dfsa.ae/public-register/', DIFC_REGISTER = 'https://www.difc.com/business/public-register';
const DP = window.DIFCParse;
const LOCAL_DIFC = 'dfsa-explorer:difc-records';
const svg = $('#cv'), vp = $('#vp'), gE = $('#ge'), gL = $('#gl'), gN = $('#gn'), stage = $('#stage'), insp = $('#insp');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FN_NAMES = Nz.FUNCTIONS.map(f => f.name);
const FN_RANK = ['Senior Executive Officer', 'Licensed Director', 'Licensed Partner', 'Finance Officer', 'Compliance Officer', 'Money Laundering Reporting Officer', 'Senior Manager', 'Audit Principal'];

/* ================= dataset ================= */
let DS = null;
function loadDataset(g, origin) {
  const nodes = new Map(g.nodes.map(n => [n.id, n]));
  const edges = g.edges.filter(e => nodes.has(e.source) && nodes.has(e.target));
  const adj = new Map(); for (const id of nodes.keys()) adj.set(id, []);
  for (const e of edges) { adj.get(e.source).push(e); adj.get(e.target).push(e) }
  const idx = [...nodes.values()].map(n => ({ n, key: (n.name + ' ' + (n.ref || '') + ' ' + (n.tradingName || '') + ' ' + n.id + ' ' + (n.regNo || '') + ' ' + (n.formerNames || []).join(' ')).toLowerCase() }));
  for (const e of edges) e._reg = edgeReg(e, nodes);
  const difcN = [...nodes.values()].filter(n => n.type === 'difc_entity').length;
  const endorse = new Map(), fnCount = new Map();
  for (const n of nodes.values()) for (const x of n.endorsements || []) endorse.set(x, (endorse.get(x) || 0) + 1);
  for (const e of edges) if (e.type === 'HOLDS_ROLE_AT') for (const f of (e.functions && e.functions.length ? e.functions : ['Other'])) { const k = FN_NAMES.includes(f) ? f : 'Other'; fnCount.set(k, (fnCount.get(k) || 0) + 1) }
  const dRoleCount = new Map(); for (const e of edges) if (e.type === 'DIFC_ROLE') for (const r of e.roles && e.roles.length ? e.roles : ['Other']) { const k = DIFC_ROLES.includes(r) ? r : 'Other'; dRoleCount.set(k, (dRoleCount.get(k) || 0) + 1) }
  DS = { meta: { lastUpdated: g.lastUpdated, sample: !!g.sample, notes: g.notes || '', source: g.source || REGISTER, difcUpdated: g.difcUpdated || null }, nodes, edges, adj, idx, endorse, fnCount, dRoleCount, difcN, localDifc: 0, origin };
}
const other = (e, id) => e.source === id ? e.target : e.source;
const isDerivedFirm = e => e.type === 'SHARED_ADDRESS' || (e.type === 'RELATED_ENTITY' && e.basis === 'shared officers');
const regOf = n => n && /^difc_/.test(n.type) ? 'DIFC' : 'DFSA';
function edgeReg(e, nodes) {
  if (e.type === 'SAME_ENTITY' || e.type === 'SAME_PERSON') return 'cross';
  if (e.type === 'DIFC_ROLE') return 'DIFC';
  const a = regOf(nodes.get(e.source)), b = regOf(nodes.get(e.target));
  return a === b ? a : 'cross';
}
const DIFC_ROLES = ['Director', 'Shareholder', 'Secretary'];
const isWd = n => n.status === 'Withdrawn' || !!n.inactive;
function vtype(n) { if (n.type === 'firm') return n.external ? 'ext' : 'firm'; if (n.type === 'fund') return n.passported ? 'pf' : 'fund'; if (n.type === 'difc_entity') return 'difc'; if (n.type === 'difc_person') return n.corporate ? 'dcorp' : 'dperson'; return n.type }
const BADGE = { firm: 'F', ext: 'EXT', individual: 'AI', fund: 'FD', pf: 'PF', prohibited: '!', notice: 'N', difc: 'DE', dperson: 'DP', dcorp: 'CO' };
const TYPE_NAME = { firm: 'Firm', ext: 'External entity', individual: 'Individual', fund: 'Fund', pf: 'Passported fund', prohibited: 'Prohibited / restricted', notice: 'Notice', difc: 'DIFC entity', dperson: 'DIFC officer', dcorp: 'Company named on DIFC register' };
const SHORT_FT = { 'Authorised Firm': 'Authorised Firm', 'Registered Auditor': 'Registered Auditor', 'DNFBP': 'DNFBP', 'Authorised Market Institution': 'AMI', 'External entity': 'External' };
function subline(n) {
  const t = vtype(n);
  if (t === 'firm') return [n.ref, SHORT_FT[n.firmType] || n.firmType, n.status === 'Withdrawn' ? 'withdrawn' : ''].filter(Boolean).join(' · ');
  if (t === 'ext') return 'Not on DFSA register' + (n.regulator ? ' · ' + n.regulator : '');
  if (t === 'individual') return [n.ref, n.status === 'Withdrawn' ? 'withdrawn' : 'Authorised', n.restriction ? 'restricted' : ''].filter(Boolean).join(' · ');
  if (t === 'fund') return [n.ref, n.fundType === 'Sub Fund' ? 'Sub-fund' : '', shortCat(n.category)].filter(Boolean).join(' · ');
  if (t === 'pf') return ['Passported', n.ref || n.domicile, n.publicPrivate].filter(Boolean).join(' · ');
  if (t === 'prohibited') return [n.status, n.date ? n.date.slice(0, 4) : '', n.pendingReview ? 'under review' : ''].filter(Boolean).join(' · ');
  if (t === 'notice') return [n.noticeKind, n.date].filter(Boolean).join(' · ');
  if (t === 'difc') return ['DIFC #' + (n.regNo || '?'), n.category, n.inactive ? n.status : ''].filter(Boolean).join(' · ');
  if (t === 'dperson' || t === 'dcorp') { const rs = DS.adj.get(n.id).filter(e => e.type === 'DIFC_ROLE'); const ents = new Set(rs.map(e => e.target)); return [`DIFC · ${ents.size} entit${ents.size === 1 ? 'y' : 'ies'}`, [...new Set(rs.flatMap(e => e.roles || []))].slice(0, 2).join(', ')].filter(Boolean).join(' · ') }
  return '';
}
const shortCat = c => ({ 'Qualified Investor Fund': 'QIF', 'Exempt Fund': 'Exempt', 'Public Fund': 'Public' }[c] || c || '');

/* ================= filters ================= */
const F = { register: 'both', roles: new Set([...FN_NAMES, 'Other']), withdrawn: true, firmTypes: new Set(Nz.FIRM_TYPES), endorse: new Set(), show: { fund: true, notice: true, prohibited: true, corp: true }, derived: { officers: true, address: true, cross: true }, difcRoles: new Set([...DIFC_ROLES, 'Other']), labels: true };
let okCache = new Map();
function roleOK(e) { if (e.status === 'withdrawn' && !F.withdrawn) return false; const fs = e.functions && e.functions.length ? e.functions : ['Other']; return fs.some(f => F.roles.has(FN_NAMES.includes(f) ? f : 'Other')) }
function difcRoleOK(e) { if (e.status === 'former' && !F.withdrawn) return false; const rs = e.roles && e.roles.length ? e.roles : ['Other']; return rs.some(r => F.difcRoles.has(DIFC_ROLES.includes(r) ? r : 'Other')) }
// separate / combined registers: DFSA-only, DIFC-only, or both with the cross-register links
function regEdgeOK(e) { return F.register === 'both' || e._reg === F.register }
function regNodeOK(id) {
  if (F.register === 'both') return true;
  const n = DS.nodes.get(id); if (!n) return false;
  if (F.register === 'DFSA') return n.register !== 'DIFC' && !/^difc_/.test(n.type);
  return /^difc_/.test(n.type) || DS.adj.get(id).some(e => e.type === 'DIFC_ROLE' && e.source === id); // DFSA firms named as DIFC officers / shareholders
}
function edgeOK(e) {
  if (!regEdgeOK(e)) return false;
  if (e.type === 'HOLDS_ROLE_AT') return roleOK(e);
  if (e.type === 'DIFC_ROLE') return difcRoleOK(e);
  if (e.type === 'SAME_ENTITY' || e.type === 'SAME_PERSON') return F.derived.cross;
  if (e.type === 'SHARED_ADDRESS') return F.derived.address;
  if (e.type === 'RELATED_ENTITY' && e.basis === 'shared officers') return F.derived.officers && (F.withdrawn || (e.current || 0) > 0);
  return true;
}
function nodeOK(id) {
  if (okCache.has(id)) return okCache.get(id);
  const n = DS.nodes.get(id); let ok = true;
  if (!n || !regNodeOK(id)) ok = false;
  else if (n.type === 'difc_entity') ok = F.withdrawn || !n.inactive;
  else if (n.type === 'difc_person') {
    const rs = DS.adj.get(id).filter(e => e.type === 'DIFC_ROLE');
    ok = (!n.corporate || F.show.corp) && (!rs.length || rs.some(difcRoleOK));
  } else if (n.type === 'firm') {
    const t = n.external ? 'External entity' : (n.firmType || 'Authorised Firm');
    ok = F.firmTypes.has(t) && (F.withdrawn || n.status !== 'Withdrawn') && (!F.endorse.size || n.external || (n.endorsements || []).some(x => F.endorse.has(x)));
  } else if (n.type === 'individual') {
    const roles = DS.adj.get(id).filter(e => e.type === 'HOLDS_ROLE_AT');
    ok = (F.withdrawn || n.status !== 'Withdrawn') && (!roles.length || roles.some(roleOK));
  } else if (n.type === 'fund') ok = F.show.fund;
  else if (n.type === 'notice') ok = F.show.notice;
  else if (n.type === 'prohibited') ok = F.show.prohibited;
  okCache.set(id, ok); return ok;
}
const filtersActive = () => F.roles.size < FN_NAMES.length + 1 || !F.withdrawn || F.firmTypes.size < Nz.FIRM_TYPES.length || F.endorse.size || !F.show.fund || !F.show.notice || !F.show.prohibited || !F.show.corp || !F.derived.officers || !F.derived.address || !F.derived.cross || F.difcRoles.size < DIFC_ROLES.length + 1;

/* ================= canvas state ================= */
const C = new Map(); // id → {id,parent,collapsed,pinned,x,y}
let kids = new Map(), selected = null, focusId = null, layoutMode = 'force', bridgesOn = false;
let pathMode = false, pathA = null, PATH = null; // PATH = {nodes:[], edges:Set}
let prevVis = new Set(), lastP = null;
const undoS = [], redoS = [];
const nodeEls = new Map(); let edgeRecs = [];
function indexKids() { kids = new Map(); for (const c of C.values()) { if (c.parent && !C.has(c.parent)) c.parent = null; if (c.parent) { if (!kids.has(c.parent)) kids.set(c.parent, []); kids.get(c.parent).push(c.id) } } }
const kidsOf = id => kids.get(id) || [];
const seeds = () => [...C.values()].filter(c => !c.parent).map(c => c.id);
function isExpAncestor(a, b) { let c = C.get(b); const seen = new Set(); while (c && c.parent && !seen.has(c.id)) { seen.add(c.id); if (c.parent === a) return true; c = C.get(c.parent) } return false }
function computeVisible() {
  indexKids(); const vis = new Set();
  const walk = (id, hidden) => { const c = C.get(id); if (!c || !DS.nodes.has(id)) return; if (!hidden && (c.parent ? nodeOK(id) : regNodeOK(id))) vis.add(id); for (const k of kidsOf(id)) walk(k, hidden || c.collapsed) };
  seeds().forEach(s => walk(s, false));
  return vis;
}
function visEdges(vis) { const out = []; for (const id of vis) for (const e of DS.adj.get(id)) if (e.source === id && vis.has(e.target) && edgeOK(e)) out.push(e); return out }
function exploreOthers(id, derived) {
  const es = DS.adj.get(id).filter(e => edgeOK(e) && (derived ? isDerivedFirm(e) : !isDerivedFirm(e)));
  const seen = new Map();
  for (const e of es) { const o = other(e, id); if (!nodeOK(o)) continue; if (!seen.has(o)) seen.set(o, e) }
  return seen; // other id → first edge
}
function hiddenCount(id, vis) { let n = 0; for (const o of exploreOthers(id, false).keys()) if (!vis.has(o)) n++; return n }

/* ================= history & persistence ================= */
const snapCanvas = () => JSON.stringify([...C.values()].map(c => ({ id: c.id, parent: c.parent, collapsed: !!c.collapsed, pinned: !!c.pinned, x: c.x == null ? null : Math.round(c.x), y: c.y == null ? null : Math.round(c.y) })));
function restoreCanvas(s, keepPos = true) {
  const old = new Map(C); C.clear();
  for (const r of JSON.parse(s)) { if (!DS.nodes.has(r.id)) continue; const o = old.get(r.id); C.set(r.id, { ...r, x: keepPos && o ? o.x : r.x, y: keepPos && o ? o.y : r.y }) }
  if (selected && !C.has(selected)) selected = null;
}
function mutate(fn, opts = {}) {
  const before = snapCanvas(); const r = fn();
  if (snapCanvas() !== before) { undoS.push(before); if (undoS.length > 150) undoS.shift(); redoS.length = 0 }
  update(opts); return r;
}
function doUndo() { if (!undoS.length) return toast('Nothing to undo'); redoS.push(snapCanvas()); restoreCanvas(undoS.pop()); update({}); toast('Undone') }
function doRedo() { if (!redoS.length) return toast('Nothing to redo'); undoS.push(snapCanvas()); restoreCanvas(redoS.pop()); update({}); toast('Redone') }
const storeKey = () => 'dfsa-explorer:' + (DS.meta.lastUpdated || 'x') + (DS.origin === 'custom' ? ':custom' : '');
const viewKey = 'dfsa-explorer:view'; // register choice survives dataset refreshes
let saveT = 0;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(storeKey(), JSON.stringify({ canvas: snapCanvas(), layout: layoutMode, filters: { register: F.register, roles: [...F.roles], withdrawn: F.withdrawn, firmTypes: [...F.firmTypes], endorse: [...F.endorse], show: F.show, derived: F.derived, difcRoles: [...F.difcRoles], labels: F.labels } })) } catch (e) { } }, 400);
}
function restoreSession() {
  try {
    const s = JSON.parse(localStorage.getItem(storeKey()) || 'null'); if (!s) return false;
    if (s.filters) { const f = s.filters; F.roles = new Set(f.roles); F.withdrawn = !!f.withdrawn; F.firmTypes = new Set(f.firmTypes); F.endorse = new Set(f.endorse || []); Object.assign(F.show, f.show || {}); Object.assign(F.derived, f.derived || {}); if (f.difcRoles) F.difcRoles = new Set(f.difcRoles); if (['DFSA', 'DIFC', 'both'].includes(f.register)) F.register = f.register; F.labels = f.labels !== false }
    if (['force', 'tree', 'radial'].includes(s.layout)) layoutMode = s.layout;
    if (s.canvas) restoreCanvas(s.canvas, false);
    return C.size > 0;
  } catch (e) { return false }
}

/* ================= measuring & layouts ================= */
const mctx = document.createElement('canvas').getContext('2d');
function fit(text, font, max) { mctx.font = font; let t = text, w = mctx.measureText(t).width; if (w > max) { while (t.length > 1 && mctx.measureText(t + '…').width > max) t = t.slice(0, -1); t = t.trimEnd() + '…'; w = mctx.measureText(t).width } return [t, w] }
function sizeNode(c) {
  const n = DS.nodes.get(c.id);
  const [lab, lw] = fit(n.name || n.id, '600 12.5px Inter, system-ui, sans-serif', 230);
  const [sub, sw] = fit(subline(n), '500 10.5px Inter, system-ui, sans-serif', 230);
  const bw = BADGE[vtype(n)].length > 2 ? 30 : 24;
  c._lab = lab; c._sub = sub; c._bw = bw; c._w = Math.round(Math.max(lw, sw) + bw + 34); c._h = 40;
}
function centerMap(P) { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of P.values()) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y) } if (!isFinite(x0)) return; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; for (const p of P.values()) { p.x -= cx; p.y -= cy } }
function layoutParents(vis) { // nearest visible exploration ancestor
  const lp = new Map();
  for (const id of vis) { let c = C.get(C.get(id).parent); while (c && !vis.has(c.id)) c = C.get(c.parent); lp.set(id, c ? c.id : null) }
  return lp;
}
function layoutTree(vis) {
  const lp = layoutParents(vis), ch = new Map();
  for (const id of vis) { const p = lp.get(id); if (p) { if (!ch.has(p)) ch.set(p, []); ch.get(p).push(id) } }
  const order = id => (ch.get(id) || []).sort((a, b) => rankOf(id, a) - rankOf(id, b));
  const rs = [...vis].filter(id => !lp.get(id));
  const P = new Map(), colGap = 80, rowGap = 10, dep = new Map(), dw = [];
  const walk = (id, d) => { dep.set(id, d); dw[d] = Math.max(dw[d] || 0, C.get(id)._w); order(id).forEach(k => walk(k, d + 1)) };
  rs.forEach(r => walk(r, 0));
  const colL = [0]; for (let d = 1; d < dw.length; d++) colL[d] = colL[d - 1] + dw[d - 1] + colGap;
  const sub = new Map(), gap = k => rowGap + ((ch.get(k) || []).length ? 10 : 0);
  const meas = id => { const ks = ch.get(id) || []; let s = 0; ks.forEach((k, i) => { s += meas(k) + (i < ks.length - 1 ? gap(k) : 0) }); const v = Math.max(C.get(id)._h, s); sub.set(id, v); return v };
  const place = (id, top) => { const c = C.get(id), s = sub.get(id); P.set(id, { x: colL[dep.get(id)] + c._w / 2, y: top + s / 2 }); const ks = ch.get(id) || []; let tot = 0; ks.forEach((k, i) => { tot += sub.get(k) + (i < ks.length - 1 ? gap(k) : 0) }); let y = top + (s - tot) / 2; for (const k of ks) { place(k, y); y += sub.get(k) + gap(k) } };
  let top = 0; for (const r of rs) { meas(r); place(r, top); top += sub.get(r) + 50 }
  centerMap(P); return P;
}
function rankOf(parent, id) {
  const e = DS.adj.get(id).find(x => other(x, id) === parent);
  const n = DS.nodes.get(id), t = ['individual', 'dperson', 'fund', 'pf', 'firm', 'difc', 'dcorp', 'ext', 'notice', 'prohibited'].indexOf(vtype(n));
  if (e && e.type === 'DIFC_ROLE') { const r = Math.min(...(e.roles || ['x']).map(x => { const i = ['Director', 'Shareholder', 'Secretary'].indexOf(x); return i < 0 ? 5 : i })); return 50 + (e.status === 'former' ? 100 : 0) + r }
  if (e && (e.type === 'SAME_ENTITY' || e.type === 'SAME_PERSON')) return -1;
  if (e && e.type === 'HOLDS_ROLE_AT') { const r = Math.min(...(e.functions || ['x']).map(f => { const i = FN_RANK.indexOf(f); return i < 0 ? 9 : i })); return (e.status === 'withdrawn' ? 100 : 0) + r }
  return 200 + t * 10;
}
function layoutRadial(vis, E, fid) {
  const P = new Map(), tk = new Map(), nb = new Map();
  for (const id of vis) nb.set(id, []);
  for (const e of E) { nb.get(e.source).push(e.target); nb.get(e.target).push(e.source) }
  const lp = layoutParents(vis); for (const [id, p] of lp) if (p) { nb.get(id).push(p); nb.get(p).push(id) }
  let center = fid && vis.has(fid) ? fid : seeds().find(s => vis.has(s)) || [...vis][0];
  if (!center) return P;
  const seen = new Set([center]);
  const bfs = s => { const q = [s]; while (q.length) { const id = q.shift(); const c = []; for (const x of [...new Set(nb.get(id))].sort((a, b) => rankOf(id, a) - rankOf(id, b))) if (!seen.has(x)) { seen.add(x); c.push(x); q.push(x) } tk.set(id, c) } };
  bfs(center);
  for (const id of vis) if (!seen.has(id)) { seen.add(id); bfs(id); tk.get(center).push(id) }
  const wt = new Map(); const W = id => { const c = tk.get(id) || []; const v = c.length ? c.reduce((a, k) => a + W(k), 0) : 1; wt.set(id, v); return v }; W(center);
  const byD = [], dep = new Map(); const walk = (id, d) => { dep.set(id, d); (byD[d] = byD[d] || []).push(id); (tk.get(id) || []).forEach(k => walk(k, d + 1)) }; walk(center, 0);
  const wOf = id => C.get(id)._w; const R = [0];
  for (let d = 1; d < byD.length; d++) { const need = byD[d].reduce((a, id) => a + wOf(id) * 0.72 + 26, 0) / (2 * Math.PI); const m0 = Math.max(...byD[d - 1].map(wOf)), m1 = Math.max(...byD[d].map(wOf)); R[d] = Math.max(R[d - 1] + (m0 + m1) * 0.5 + 50, need) }
  const place = (id, a0, a1) => { const d = dep.get(id), a = (a0 + a1) / 2; P.set(id, { x: R[d] * Math.cos(a), y: R[d] * Math.sin(a) }); const c = tk.get(id) || []; const tot = wt.get(id); let s = a0; for (const k of c) { const sp = (a1 - a0) * wt.get(k) / tot; place(k, s, s + sp); s += sp } };
  place(center, -Math.PI, Math.PI);
  deoverlap(P, 16); return P;
}
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function layoutForce(vis, E) {
  const ids = [...vis], N = ids.length, ix = new Map(ids.map((id, i) => [id, i]));
  const X = new Float64Array(N), Y = new Float64Array(N), fixed = new Uint8Array(N), Wd = ids.map(id => C.get(id)._w);
  const rnd = rng(N * 7919 + E.length * 31 + 7); let fresh = 0;
  const lp = layoutParents(vis);
  const order = [...ids].sort((a, b) => (C.get(a).x == null) - (C.get(b).x == null));
  const placed = new Set();
  for (const id of order) {
    const i = ix.get(id), c = C.get(id);
    if (c.x != null) { X[i] = c.x; Y[i] = c.y; if (c.pinned) fixed[i] = 1; placed.add(id); continue }
    fresh++;
    let p = lp.get(id); if (p && !placed.has(p)) p = null;
    if (!p) { const e = DS.adj.get(id).find(x => placed.has(other(x, id)) && vis.has(other(x, id))); if (e) p = other(e, id) }
    let px = 0, py = 0, ax = 0, ay = 0;
    if (p) { const pi = ix.get(p); px = X[pi]; py = Y[pi]; const gp = lp.get(p); if (gp && placed.has(gp)) { ax = px - X[ix.get(gp)]; ay = py - Y[ix.get(gp)] } }
    const sib = p ? ids.filter(k => lp.get(k) === p) : []; const si = Math.max(0, sib.indexOf(id)), sn = Math.max(1, sib.length);
    const base = (ax || ay) ? Math.atan2(ay, ax) : rnd() * Math.PI * 2, spread = (ax || ay) ? Math.PI * 1.4 : Math.PI * 2;
    const a = base - spread / 2 + spread * (si + .5) / sn + (rnd() - .5) * .15, r = p ? 150 + rnd() * 40 + sn * 4 : 60 + rnd() * 300;
    X[i] = px + Math.cos(a) * r; Y[i] = py + Math.sin(a) * r; placed.add(id);
  }
  const EI = E.map(e => [ix.get(e.source), ix.get(e.target), e]).filter(x => x[0] != null && x[1] != null);
  for (const id of ids) { const p = lp.get(id); if (p && !E.some(e => (e.source === id && e.target === p) || (e.source === p && e.target === id))) EI.push([ix.get(p), ix.get(id), { type: 'EXPLORE' }]) }
  const iters = N > 260 ? 140 : N > 120 ? 200 : 280; let alpha = fresh / N > .6 ? 1 : .55;
  const fx = new Float64Array(N), fy = new Float64Array(N);
  for (let it = 0; it < iters; it++) {
    const t = alpha * (1 - it / iters) + .02; fx.fill(0); fy.fill(0);
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      let dx = X[i] - X[j], dy = Y[i] - Y[j]; let d = Math.hypot(dx, dy); if (d < .01) { dx = rnd() - .5; dy = rnd() - .5; d = .5 }
      const gap = Math.max(10, d - (Wd[i] + Wd[j]) * .3); const f = Math.min(300, 7000 / gap) / d;
      fx[i] += dx * f; fy[i] += dy * f; fx[j] -= dx * f; fy[j] -= dy * f;
    }
    for (const [i, j, e] of EI) {
      const dx = X[j] - X[i], dy = Y[j] - Y[i], d = Math.hypot(dx, dy) || 1;
      const derived = isDerivedFirm(e);
      const L = derived ? 220 + (Wd[i] + Wd[j]) * .3 : 70 + (Wd[i] + Wd[j]) * .34, s = derived ? .05 : e.type === 'EXPLORE' ? .3 : .6;
      const f = (d - L) * s / d; fx[i] += dx * f; fy[i] += dy * f; fx[j] -= dx * f; fy[j] -= dy * f;
    }
    let cx = 0, cy = 0; for (let i = 0; i < N; i++) { cx += X[i]; cy += Y[i] } cx /= N; cy /= N;
    const cap = 60 * t + 2;
    for (let i = 0; i < N; i++) {
      if (fixed[i]) continue;
      let mx = (fx[i] - (X[i] - cx) * .05) * .2 * t, my = (fy[i] - (Y[i] - cy) * .07) * .2 * t;
      const m = Math.hypot(mx, my); if (m > cap) { mx *= cap / m; my *= cap / m }
      X[i] += mx; Y[i] += my;
    }
  }
  const P = new Map(); ids.forEach((id, i) => P.set(id, { x: X[i], y: Y[i] }));
  deoverlap(P, 18); return P;
}
function deoverlap(P, pad = 14) {
  const ids = [...P.keys()], cs = ids.map(id => C.get(id)), ps = ids.map(id => P.get(id)), n = ids.length;
  const pin = cs.map(c => layoutMode === 'force' && c.pinned);
  for (let pass = 0; pass < 90; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = ps[i], b = ps[j];
      const ox = (cs[i]._w + cs[j]._w) / 2 + pad - Math.abs(a.x - b.x); if (ox <= 0) continue;
      const oy = (cs[i]._h + cs[j]._h) / 2 + pad * .7 - Math.abs(a.y - b.y); if (oy <= 0) continue;
      moved = true;
      const wi = pin[i] ? 0 : pin[j] ? 1 : .5, wj = pin[j] ? 0 : pin[i] ? 1 : .5;
      if (ox < oy * 1.6) { const s = Math.sign(a.x - b.x) || 1; a.x += s * ox * wi; b.x -= s * ox * wj }
      else { const s = Math.sign(a.y - b.y) || 1; a.y += s * oy * wi; b.y -= s * oy * wj }
    }
    if (!moved) break;
  }
}

/* ================= rendering ================= */
function bridgeScore(id) {
  const n = DS.nodes.get(id); if (!n) return 0;
  if (n.type === 'individual') { const fs = new Set(DS.adj.get(id).filter(e => e.type === 'HOLDS_ROLE_AT' && roleOK(e) && nodeOK(e.target)).map(e => e.target)); return fs.size >= 2 ? fs.size : 0 }
  if (n.type === 'firm' || n.type === 'difc_entity') { const r = new Set(DS.adj.get(id).filter(e => isDerivedFirm(e) && edgeOK(e) && nodeOK(other(e, id))).map(e => other(e, id))); return r.size }
  if (n.type === 'difc_person') { const es = new Set(DS.adj.get(id).filter(e => e.type === 'DIFC_ROLE' && e.source === id && difcRoleOK(e) && nodeOK(e.target)).map(e => e.target)); return es.size >= 2 ? es.size : 0 }
  return 0;
}
function buildNodeEl(id) {
  const g = mk('g', { 'data-id': id });
  g.append(mk('rect', { class: 'halo' }), mk('rect', { class: 'ring' }), mk('rect', { class: 'nb' }), mk('rect', { class: 'tb2', rx: 5, height: 16 }), mk('text', { class: 'tbt', dy: '.35em' }), mk('text', { class: 'lb' }), mk('text', { class: 'sb' }), mk('title'));
  const kn = mk('g', { class: 'kn' }); kn.append(mk('rect', { rx: 10, height: 20, y: -10 }), mk('text', { dy: '.35em' })); g.append(kn);
  const bc = mk('g', { class: 'bc' }); bc.append(mk('rect', { rx: 8, height: 16, y: -8 }), mk('text', { dy: '.35em' })); g.append(bc);
  return g;
}
function updateNodeEl(g, c, vis) {
  const n = DS.nodes.get(c.id), t = vtype(n), w = c._w, h = c._h;
  const more = hiddenCount(c.id, vis), hasKids = kidsOf(c.id).some(k => C.get(k));
  const bs = bridgesOn ? bridgeScore(c.id) : 0;
  const cls = ['nd', n.type, t, isWd(n) ? 'wd' : '', n.restriction && n.type === 'individual' ? 'restricted' : '', !c.parent ? 'seed' : '', selected === c.id ? 'sel' : '', more ? 'more' : '', bs ? 'bridge' : '', PATH && PATH.nodes.includes(c.id) ? 'onpath' : '', pathA === c.id ? 'pathA' : ''];
  g.setAttribute('class', cls.filter(Boolean).join(' '));
  const rx = t === 'individual' || t === 'prohibited' || t === 'dperson' ? 20 : t === 'notice' ? 4 : 8;
  const [halo, ring, nb, tb, tbt, lb, sb, title, kn, bc] = g.children;
  for (const [r, o] of [[halo, 6], [ring, 4], [nb, 0]]) { r.setAttribute('x', -w / 2 - o); r.setAttribute('y', -h / 2 - o); r.setAttribute('width', w + o * 2); r.setAttribute('height', h + o * 2); r.setAttribute('rx', rx + o) }
  tb.setAttribute('x', -w / 2 + 9); tb.setAttribute('y', -8); tb.setAttribute('width', c._bw);
  tbt.setAttribute('x', -w / 2 + 9 + c._bw / 2); tbt.textContent = BADGE[t];
  const tx = -w / 2 + 9 + c._bw + 8;
  lb.setAttribute('x', tx); lb.setAttribute('y', -3); lb.textContent = c._lab;
  sb.setAttribute('x', tx); sb.setAttribute('y', 12); sb.textContent = c._sub;
  title.textContent = `${n.name}\n${TYPE_NAME[t]}${n.ref ? ' · ' + n.ref : ''}${more ? `\n${more} more connection${more > 1 ? 's' : ''} — double-click to explode` : ''}`;
  const txt = more ? '+' + more : hasKids && !c.collapsed ? '−' : '';
  kn.style.visibility = txt ? '' : 'hidden';
  const kw = more ? Math.max(26, 12 + String(txt).length * 7) : 20;
  kn.children[0].setAttribute('width', kw); kn.children[0].setAttribute('x', -kw / 2); kn.children[1].textContent = txt; kn.setAttribute('transform', `translate(${w / 2},0)`);
  const bt = bs ? (n.type === 'individual' ? bs + ' firms' : n.type === 'difc_person' ? bs + ' entities' : bs + ' linked') : '';
  const bw = 12 + bt.length * 6;
  bc.children[0].setAttribute('width', bw); bc.children[0].setAttribute('x', -bw / 2); bc.children[1].textContent = bt; bc.setAttribute('transform', `translate(${-w / 2 + bw / 2 + 6},${-h / 2 - 6})`);
}
const MARK = { HOLDS_ROLE_AT: 'mK', MANAGES_FUND: 'mG', HAS_SUB_FUND: 'mG', APPOINTED_AGENT: 'mT', DIFC_ROLE: 'mD' };
function edgeLabel(e) {
  if (e.type === 'HOLDS_ROLE_AT' || e.type === 'DIFC_ROLE') return e.label || '';
  if (e.type === 'SAME_ENTITY') return 'same entity';
  if (e.type === 'SAME_PERSON') return 'same person?';
  if (e.type === 'MANAGES_FUND') return 'manages';
  if (e.type === 'APPOINTED_AGENT') return 'agent';
  if (e.type === 'SHARED_ADDRESS') return 'same address';
  if (e.type === 'RELATED_ENTITY') return e.basis === 'shared officers' ? (e.count || '') + ' shared' : e.basis === 'notice' ? '' : (e.label || '');
  return '';
}
function renderStructure(vis, E) {
  for (const id of vis) {
    const c = C.get(id); let g = nodeEls.get(id);
    if (!g) { g = buildNodeEl(id); gN.appendChild(g); nodeEls.set(id, g) }
    g._exit = undefined; g.style.opacity = '';
    updateNodeEl(g, c, vis);
  }
  for (const [id, g] of nodeEls) if (!vis.has(id)) {
    let p = C.get(id) && C.get(id).parent; while (p && !vis.has(p)) p = C.get(p) && C.get(p).parent;
    g._exit = p || '__gone';
    if (g._x == null) { const c = C.get(id); g._x = c && c.x != null ? c.x : 0; g._y = c && c.y != null ? c.y : 0 }
  }
  gE.textContent = ''; gL.textContent = '';
  const pairN = new Map(), pairI = new Map();
  for (const e of E) { const k = [e.source, e.target].sort().join('|'); pairN.set(k, (pairN.get(k) || 0) + 1) }
  edgeRecs = E.map(e => {
    const k = [e.source, e.target].sort().join('|'); const i = pairI.get(k) || 0; pairI.set(k, i + 1);
    const cls = ['e', e.type, e.status === 'withdrawn' || e.status === 'former' ? 'wd' : '', e.basis === 'notice' ? 'notice' : '', e.basis === 'register reference' ? 'pro' : '', PATH && PATH.edges.has(e.id) ? 'path' : ''].filter(Boolean).join(' ');
    const p = mk('path', { class: cls });
    const m = e.basis === 'register reference' ? 'mR' : MARK[e.type]; if (m) p.setAttribute('marker-end', `url(#${m})`);
    const tt = mk('title'); tt.textContent = edgeTitle(e); p.append(tt);
    gE.appendChild(p);
    let t = null; const lab = edgeLabel(e);
    if (lab) { t = mk('text', { class: 'el' }); t.textContent = lab; gL.appendChild(t) }
    return { e, p, t, off: (i - (pairN.get(k) - 1) / 2) * 30 };
  });
  svg.classList.toggle('bridges', bridgesOn); svg.classList.toggle('nolabels', !F.labels);
  highlight();
}
function edgeTitle(e) {
  const a = DS.nodes.get(e.source), b = DS.nodes.get(e.target);
  if (e.type === 'HOLDS_ROLE_AT') return `${a.name} → ${b.name}\n${(e.functions || []).join(', ') || 'Role'}\n${e.status === 'withdrawn' ? 'Withdrawn' : 'Current'}${e.from ? ' · from ' + e.from : ''}${e.to ? ' to ' + e.to : ''}`;
  if (e.type === 'RELATED_ENTITY' && e.basis === 'shared officers') return `${a.name} ↔ ${b.name}\n${e.count} shared officer(s), ${e.current || 0} current (derived)`;
  if (e.type === 'SHARED_ADDRESS') return `${a.name} ↔ ${b.name}\nSame registered address (derived)`;
  if (e.type === 'DIFC_ROLE') return `${a.name} → ${b.name}\n${(e.roles || []).join(', ') || 'Officer'} (DIFC register)\n${e.status === 'former' ? 'Former' + (e.to ? ' · until ' + e.to : '') : 'Current'}`;
  if (e.type === 'SAME_ENTITY') return `${a.name} (DIFC) ↔ ${b.name} (DFSA)\nSame legal entity — ${e.basis === 'manual' ? 'linked manually' : 'matched by exact normalised name (derived)'}`;
  if (e.type === 'SAME_PERSON') return `${a.name} (DIFC) ↔ ${b.name} (DFSA)\nLikely the same person: same name and an officer of the matched firm (derived — verify)`;
  return `${a.name} → ${b.name}\n${e.type.replace(/_/g, ' ').toLowerCase()}${e.basis ? ' · ' + e.basis : ''}`;
}
function clipPt(c, tx, ty, pad = 0) { const dx = tx - c.x, dy = ty - c.y; if (!dx && !dy) return [c.x, c.y]; const hw = c._w / 2 + pad, hh = c._h / 2 + pad; const s = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity); return [c.x + dx * s, c.y + dy * s] }
function paint() {
  for (const [id, g] of nodeEls) {
    let x, y; if (g._exit !== undefined) { x = g._x; y = g._y } else { const c = C.get(id); if (!c || c.x == null) continue; x = c.x; y = c.y }
    g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
  }
  for (const r of edgeRecs) {
    const a = C.get(r.e.source), b = C.get(r.e.target); if (!a || !b || a.x == null || b.x == null) continue;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const off = r.off + (r.e.type === 'SHARED_ADDRESS' || (r.e.type === 'RELATED_ENTITY' && r.e.basis === 'shared officers') ? Math.min(40, len * .12) : 0);
    const cx = (a.x + b.x) / 2 - dy / len * off, cy = (a.y + b.y) / 2 + dx / len * off;
    const p1 = clipPt(a, cx, cy, 2), p2 = clipPt(b, cx, cy, MARK[r.e.type] ? 4 : 2);
    r.p.setAttribute('d', off ? `M${p1[0].toFixed(1)},${p1[1].toFixed(1)}Q${cx.toFixed(1)},${cy.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}` : `M${p1[0].toFixed(1)},${p1[1].toFixed(1)}L${p2[0].toFixed(1)},${p2[1].toFixed(1)}`);
    if (r.t) { const lx = .25 * p1[0] + .5 * cx + .25 * p2[0], ly = .25 * p1[1] + .5 * cy + .25 * p2[1]; r.t.setAttribute('x', lx.toFixed(1)); r.t.setAttribute('y', (ly + 3.5).toFixed(1)) }
  }
}
function highlight() { for (const r of edgeRecs) r.p.classList.toggle('hl', !!selected && (r.e.source === selected || r.e.target === selected)) }
let animRaf = 0, animEnd = null;
function animate(P, enter) {
  if (animRaf) { cancelAnimationFrame(animRaf); animRaf = 0; if (animEnd) animEnd() }
  const from = new Map();
  for (const [id, t] of P) {
    const c = C.get(id);
    if (c.x != null && !enter.has(id)) { from.set(id, { x: c.x, y: c.y }); continue }
    let a = C.get(c.parent), src = null;
    while (a) { if (from.has(a.id)) { src = from.get(a.id); break } if (a.x != null && !enter.has(a.id)) { src = { x: a.x, y: a.y }; break } a = C.get(a.parent) }
    from.set(id, src ? { ...src } : c.x != null ? { x: c.x, y: c.y } : { x: t.x, y: t.y });
  }
  const exits = [...nodeEls].filter(([, g]) => g._exit !== undefined).map(([id, g]) => { const tg = g._exit !== '__gone' ? (P.get(g._exit) || { x: g._x, y: g._y }) : { x: g._x, y: g._y }; return { id, g, fx: g._x, fy: g._y, tx: tg.x, ty: tg.y } });
  for (const id of enter) { const g = nodeEls.get(id); if (g) g.style.opacity = '0' }
  const dur = reduceMotion ? 0 : 520, t0 = performance.now(), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  animEnd = () => {
    for (const [id, t] of P) { const c = C.get(id); if (c) { c.x = t.x; c.y = t.y } }
    for (const x of exits) if (x.g._exit !== undefined) { x.g.remove(); nodeEls.delete(x.id); const c = C.get(x.id); if (c && !c.pinned) { c.x = null; c.y = null } }
    for (const id of enter) { const g = nodeEls.get(id); if (g) g.style.opacity = '' }
    paint(); animEnd = null;
  };
  const step = now => {
    const k = dur ? Math.min(1, (now - t0) / dur) : 1, e = ease(k);
    for (const [id, t] of P) { const f = from.get(id), c = C.get(id); c.x = f.x + (t.x - f.x) * e; c.y = f.y + (t.y - f.y) * e }
    for (const x of exits) { x.g._x = x.fx + (x.tx - x.fx) * e; x.g._y = x.fy + (x.ty - x.fy) * e; x.g.style.opacity = String(1 - e) }
    for (const id of enter) { const g = nodeEls.get(id); if (g) g.style.opacity = String(Math.min(1, e * 1.4)) }
    paint(); if (k < 1) animRaf = requestAnimationFrame(step); else { animRaf = 0; animEnd && animEnd() }
  };
  animRaf = requestAnimationFrame(step);
}

/* ================= camera ================= */
let view = { x: 0, y: 0, k: 1 }, camRaf = 0;
function applyView() { vp.setAttribute('transform', `translate(${view.x.toFixed(2)},${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`); const s = 22 * Math.max(.5, Math.min(2, view.k)); stage.style.backgroundSize = `${s}px ${s}px`; stage.style.backgroundPosition = `${view.x % s}px ${view.y % s}px` }
function availRect() { const W = stage.clientWidth, H = stage.clientHeight, open = insp.classList.contains('open'); if (open && W > 720) return { x: 0, y: 0, w: W - 394, h: H - 56 }; if (open) return { x: 0, y: 0, w: W, h: H * .4 }; return { x: 0, y: 0, w: W, h: H - (W > 720 ? 56 : 0) } }
function tweenView(to, dur = reduceMotion ? 0 : 480) { cancelAnimationFrame(camRaf); const fr = { ...view }, t0 = performance.now(); const step = now => { const k = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3); view.x = fr.x + (to.x - fr.x) * e; view.y = fr.y + (to.y - fr.y) * e; view.k = fr.k + (to.k - fr.k) * e; applyView(); if (k < 1) camRaf = requestAnimationFrame(step) }; camRaf = requestAnimationFrame(step) }
function bbox(ids, P) { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const id of ids) { const c = C.get(id), p = P && P.get(id) || c; if (!c || p.x == null) continue; x0 = Math.min(x0, p.x - c._w / 2); x1 = Math.max(x1, p.x + c._w / 2); y0 = Math.min(y0, p.y - c._h / 2); y1 = Math.max(y1, p.y + c._h / 2) } return isFinite(x0) ? { x0, x1, y0, y1 } : null }
function viewFor(b, maxK = 1.25, pad = 50) { const R = availRect(); const k = clamp(Math.min((R.w - pad * 2) / Math.max(1, b.x1 - b.x0), (R.h - pad * 2) / Math.max(1, b.y1 - b.y0)), .12, maxK); return { k, x: R.x + R.w / 2 - (b.x0 + b.x1) / 2 * k, y: R.y + R.h / 2 - (b.y0 + b.y1) / 2 * k } }
function fitView() { const b = bbox(prevVis, lastP); if (b) tweenView(viewFor(b)) }
function centerOn(id) { id = id || focusId || selected; const c = id && C.get(id); if (!c) return fitView(); const p = lastP && lastP.get(id) || c; if (p.x == null) return; const R = availRect(), k = Math.max(view.k, .85); tweenView({ k, x: R.x + R.w / 2 - p.x * k, y: R.y + R.h / 2 - p.y * k }) }
function reveal(ids, P) { const b = bbox(ids.filter(i => P.has(i)), P); if (!b) return; const R = availRect(), m = 30; const sx0 = b.x0 * view.k + view.x, sx1 = b.x1 * view.k + view.x, sy0 = b.y0 * view.k + view.y, sy1 = b.y1 * view.k + view.y; if (sx0 >= R.x + m && sx1 <= R.x + R.w - m && sy0 >= R.y + m && sy1 <= R.y + R.h - m) return; tweenView(viewFor(b, view.k, 60)) }

/* ================= update loop ================= */
function update(opts = {}) {
  okCache = new Map();
  const vis = computeVisible();
  for (const id of vis) sizeNode(C.get(id));
  const E = visEdges(vis);
  const enter = new Set([...vis].filter(id => !prevVis.has(id) || C.get(id).x == null));
  let P;
  if (opts.layout === false && ![...vis].some(id => C.get(id).x == null)) P = new Map([...vis].map(id => [id, { x: C.get(id).x, y: C.get(id).y }]));
  else if (layoutMode === 'tree') P = layoutTree(vis);
  else if (layoutMode === 'radial') P = layoutRadial(vis, E, focusId || selected);
  else P = layoutForce(vis, E);
  const anchor = opts.noAnchor ? null : [opts.focus, selected, ...seeds()].find(a => a && P.has(a) && C.get(a).x != null && !enter.has(a));
  if (anchor && layoutMode !== 'force') { const c = C.get(anchor), t = P.get(anchor), dx = c.x - t.x, dy = c.y - t.y; for (const p of P.values()) { p.x += dx; p.y += dy } }
  renderStructure(vis, E);
  animate(P, enter);
  prevVis = vis; lastP = P;
  if (opts.fit) setTimeout(fitView, opts.fitDelay || 0);
  else if (opts.reveal) reveal(opts.reveal, P);
  else if (opts.focus && P.has(opts.focus)) reveal([opts.focus, ...kidsOf(opts.focus)], P);
  else if (!anchor && P.size) fitView();
  refreshChrome(vis, E);
  persist();
}
function refreshChrome(vis, E) {
  vis = vis || prevVis;
  const counts = {}; for (const id of vis) { const t = vtype(DS.nodes.get(id)); counts[t] = (counts[t] || 0) + 1 }
  const ecount = (E || edgeRecs.map(r => r.e)).length;
  const legend = ['firm', 'individual', 'fund', 'pf', 'prohibited', 'notice', 'ext', 'difc', 'dperson', 'dcorp'].filter(t => counts[t]).map(t => `<span class="lg"><span class="tb t-${t === 'ext' ? 'ext' : t}">${BADGE[t]}</span>${esc(TYPE_NAME[t])} <b>${counts[t]}</b></span>`).join('');
  const edgeKey = `<span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--e-role)" stroke-width="2"/></svg>role</span><span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--c-fund)" stroke-width="2"/></svg>manages</span><span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--c-pf)" stroke-width="2" stroke-dasharray="5 3"/></svg>agent</span><span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--c-rel)" stroke-width="2" stroke-dasharray="5 3"/></svg>shared officers</span><span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--amber)" stroke-width="2.4" stroke-dasharray="1.5 4" stroke-linecap="round"/></svg>same address</span>`;
  const hasT = t => (E || edgeRecs.map(r => r.e)).some(e => e.type === t);
  const difcKey = (hasT('DIFC_ROLE') ? `<span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--c-difc)" stroke-width="2"/></svg>DIFC officer</span>` : '') + (hasT('SAME_ENTITY') || hasT('SAME_PERSON') ? `<span class="lg"><svg viewBox="0 0 26 8"><path d="M1 4h24" stroke="var(--c-cross)" stroke-width="3" stroke-dasharray="7 3"/></svg>DFSA ↔ DIFC</span>` : '');
  $('#legend').innerHTML = vis.size ? `<span class="lg"><b>${vis.size}</b>&nbsp;nodes · <b>${ecount}</b>&nbsp;links</span>${legend}${edgeKey}${difcKey}` : '';
  $('#legend').style.display = vis.size ? '' : 'none';
  $$('.seg button[data-lay]').forEach(b => b.classList.toggle('on', b.dataset.lay === layoutMode));
  $$('.seg button[data-reg]').forEach(b => b.classList.toggle('on', b.dataset.reg === F.register));
  $('#bUndo').disabled = !undoS.length; $('#bRedo').disabled = !redoS.length;
  $('#bBridges').classList.toggle('on', bridgesOn); $('#bPath').classList.toggle('on', pathMode);
  $('#fDot').classList.toggle('on', !!filtersActive());
  renderEmpty(); renderPathCard(); renderInspector(); renderFoot();
}

/* ================= exploring ================= */
const EXPLODE_LIMIT = 40;
function explode(id, { derived = false, all = false } = {}) {
  const c = C.get(id); if (!c) return;
  const others = exploreOthers(id, derived);
  const add = [...others.keys()].filter(o => !prevVis.has(o)).sort((a, b) => rankOf(id, a) - rankOf(id, b) || DS.nodes.get(a).name.localeCompare(DS.nodes.get(b).name));
  focusId = id;
  if (!add.length) {
    if (c.collapsed && kidsOf(id).length) { mutate(() => { c.collapsed = false }, { focus: id }); return }
    toast(derived ? 'No further related firms under the current filters' : 'All connections are already on the canvas'); return;
  }
  if (add.length > EXPLODE_LIMIT && !all) {
    openModal(`<div class="mh"><h3>${add.length} connections</h3><button class="x" data-close>×</button></div><p>“${esc(DS.nodes.get(id).name)}” has ${add.length} ${derived ? 'related firms' : 'connections'} not yet shown. Adding them all can crowd the canvas; you can also narrow it with Filters first.</p><div class="mfoot"><button class="b" data-close>Cancel</button><button class="b" id="exSome">Add the first ${EXPLODE_LIMIT}</button><button class="b pri" id="exAll">Add all ${add.length}</button></div>`);
    $('#exSome').onclick = () => { closeModal(); doExplode(id, add.slice(0, EXPLODE_LIMIT), derived) };
    $('#exAll').onclick = () => { closeModal(); doExplode(id, add, derived) };
    return;
  }
  doExplode(id, add, derived);
}
function doExplode(id, add, derived) {
  const c = C.get(id);
  mutate(() => {
    c.collapsed = false;
    for (const o of add) { const ex = C.get(o); if (ex) { if (!isExpAncestor(o, id)) ex.parent = id } else C.set(o, { id: o, parent: id, collapsed: false, x: null, y: null }) }
  }, { focus: id });
  toast(`Added ${add.length} ${derived ? 'related firm' : 'connection'}${add.length > 1 ? 's' : ''} for ${DS.nodes.get(id).name}`);
}
function collapse(id) { const c = C.get(id); if (!c || c.collapsed || !kidsOf(id).length) return; focusId = id; mutate(() => { c.collapsed = true }, { focus: id }) }
function toggle(id) { const c = C.get(id); if (!c) return; if (hiddenCount(id, prevVis)) explode(id); else if (kidsOf(id).length && !c.collapsed) collapse(id); else explode(id) }
function seed(id, { explodeIt = false } = {}) {
  if (!DS.nodes.has(id)) return;
  closeResults();
  if (prevVis.has(id)) { select(id); centerOn(id); if (explodeIt) explode(id); return }
  const R = availRect(), w = { x: (R.w / 2 - view.x) / view.k, y: (R.h / 2 - view.y) / view.k };
  mutate(() => { const ex = C.get(id); if (ex) { ex.parent = null; ex.collapsed = false } else C.set(id, { id, parent: null, collapsed: false, x: C.size ? null : w.x, y: C.size ? null : w.y }); selected = id; focusId = id }, { focus: id });
  if (explodeIt) setTimeout(() => explode(id), 60);
  try { history.replaceState(null, '', '#' + id) } catch (e) { }
}
function addVia(id, via) {
  if (prevVis.has(id)) { select(id); centerOn(id); return }
  mutate(() => { const ex = C.get(id); if (ex) { if (!isExpAncestor(id, via)) ex.parent = via } else C.set(id, { id, parent: via && C.has(via) ? via : null, collapsed: false, x: null, y: null }); if (via && C.get(via)) C.get(via).collapsed = false }, { focus: via || id, reveal: [id, via].filter(Boolean) });
}
function removeBranch(id) {
  const all = new Set(); const walk = x => { all.add(x); kidsOf(x).forEach(walk) }; walk(id);
  mutate(() => { for (const x of all) C.delete(x); if (all.has(selected)) selected = null; if (all.has(focusId)) focusId = null; if (PATH && PATH.nodes.some(x => all.has(x))) PATH = null });
  toast(`Removed ${all.size} node${all.size > 1 ? 's' : ''} from the canvas · Ctrl+Z to undo`);
}

/* ---- shortest path ---- */
function shortestPath(a, b) {
  if (a === b) return null;
  const prev = new Map([[a, null]]), q = [a]; let found = false;
  while (q.length && prev.size < 300000) {
    const id = q.shift();
    for (const e of DS.adj.get(id)) {
      if (isDerivedFirm(e) || !edgeOK(e)) continue;
      const o = other(e, id); if (prev.has(o)) continue;
      if (o !== b && !nodeOK(o)) continue;
      prev.set(o, [id, e]); if (o === b) { found = true; break } q.push(o);
    }
    if (found) break;
  }
  if (!found) return null;
  const nodes = [b], edges = new Set(); let cur = b;
  while (prev.get(cur)) { const [p, e] = prev.get(cur); edges.add(e.id); nodes.unshift(p); cur = p }
  return { nodes, edges };
}
function runPath(a, b) {
  const res = shortestPath(a, b);
  pathMode = false; pathA = null; svg.classList.remove('pathing'); $('#mode').classList.remove('on');
  if (!res) { toast(`No connection found between ${DS.nodes.get(a).name} and ${DS.nodes.get(b).name} under the current filters`); refreshChrome(); update({ layout: false }); return }
  PATH = res;
  mutate(() => {
    if (!C.has(a)) C.set(a, { id: a, parent: null, collapsed: false, x: null, y: null });
    for (let i = 1; i < res.nodes.length; i++) {
      const id = res.nodes[i], p = res.nodes[i - 1]; const ex = C.get(id);
      C.get(p).collapsed = false;
      if (!ex) C.set(id, { id, parent: p, collapsed: false, x: null, y: null });
      else if (!prevVis.has(id) && !isExpAncestor(id, p)) ex.parent = p;
    }
    selected = b;
  }, { reveal: res.nodes });
  toast(`Shortest path: ${res.nodes.length - 1} hop${res.nodes.length > 2 ? 's' : ''}`);
}
function startPath(from) {
  pathMode = true; pathA = from || selected || null; PATH = null;
  svg.classList.add('pathing');
  const m = $('#mode'); m.textContent = pathA ? `Path from “${DS.nodes.get(pathA).name}” — click the target node · Esc to cancel` : 'Click the first node, then the second · Esc to cancel'; m.classList.add('on');
  update({ layout: false });
}
function endPathMode() { pathMode = false; pathA = null; svg.classList.remove('pathing'); $('#mode').classList.remove('on'); update({ layout: false }) }
function renderPathCard() {
  const el = $('#pathCard');
  if (!PATH) { el.classList.remove('on'); el.innerHTML = ''; return }
  const parts = [];
  PATH.nodes.forEach((id, i) => {
    if (i) { const e = DS.edges.find(x => PATH.edges.has(x.id) && ((x.source === PATH.nodes[i - 1] && x.target === id) || (x.target === PATH.nodes[i - 1] && x.source === id))); parts.push(`<span class="arr">${esc(e ? (edgeLabel(e) || e.type.replace(/_/g, ' ').toLowerCase()) : '')} →</span>`) }
    parts.push(`<button class="stp" data-go="${esc(id)}">${esc(DS.nodes.get(id).name)}</button>`);
  });
  el.innerHTML = `<b style="white-space:nowrap">${PATH.nodes.length - 1} hops</b><div class="steps">${parts.join('')}</div><button class="x" id="pathX" aria-label="Clear path">×</button>`;
  el.classList.add('on');
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { select(b.dataset.go); centerOn(b.dataset.go) });
  $('#pathX').onclick = () => { PATH = null; update({ layout: false }) };
}

/* ================= inspector ================= */
const fmtDate = s => { if (!s) return ''; const d = new Date(s + (s.length === 10 ? 'T00:00:00Z' : '')); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) };
function regLink(n) {
  const t = vtype(n);
  if (DS.meta.sample && (n.source === 'sample' || !/^difc_/.test(n.type))) return `<p class="muted" style="margin:2px 0 6px">Sample entity — fictitious, not on the ${regOf(n)} register.</p>`;
  if (t === 'dperson' || t === 'dcorp') return `<p class="muted" style="margin:2px 0 6px">Named on the DIFC Public Register. ${t === 'dperson' ? 'People are matched across DIFC entities by name only — the same name can be different people.' : 'Not itself a DIFC entity in this dataset.'}</p>`;
  if (t === 'difc') return n.url && !n.urlGuessed && /^https:\/\//.test(n.url) ? `<a class="reglink difc" href="${esc(n.url)}" target="_blank" rel="noopener">Open official DIFC register entry ↗</a>` : `<a class="reglink difc" href="${DIFC_REGISTER}" target="_blank" rel="noopener">Find on the DIFC register ↗</a> <span class="muted">(search ${esc(n.regNo || n.name)})</span>`;
  if (t === 'ext') return `<p class="muted" style="margin:2px 0 6px">Named on the register but not itself a DFSA-registered entity.</p>`;
  if (!n.url) return '';
  if (n.urlGuessed) { const cat = { firm: 'firms', individual: 'individuals', fund: 'funds', pf: 'passport-funds', prohibited: 'prohibited-individuals' }[t] || ''; return `<a class="reglink" href="${esc(REGISTER + cat)}" target="_blank" rel="noopener">Find on the DFSA register ↗</a> <span class="muted">(search ${esc(n.ref || n.name)})</span>` }
  return /^https:\/\//.test(n.url) ? `<a class="reglink" href="${esc(n.url)}" target="_blank" rel="noopener">${/\.pdf($|\?)/i.test(n.url) ? 'Open DFSA decision notice (PDF) ↗' : 'Open official DFSA register entry ↗'}</a>` : '';
}
function rowFor(id, via, small, cls = '') {
  const n = DS.nodes.get(id); if (!n) return ''; const t = vtype(n); const on = prevVis.has(id);
  return `<li class="li ${cls}"><span class="tb t-${t}">${BADGE[t]}</span><button class="go" data-go="${esc(id)}" data-via="${esc(via)}"><b>${esc(n.name)}</b><small>${esc(small || subline(n))}</small></button><button class="add ${on ? 'on' : ''}" data-add="${esc(id)}" data-via="${esc(via)}" title="${on ? 'On canvas — show' : 'Add to canvas'}">${on ? '◉' : '+'}</button></li>`;
}
function renderInspector() {
  const n = selected && DS.nodes.get(selected);
  insp.classList.toggle('open', !!n); document.body.classList.toggle('insp-open', !!n);
  if (!n) { insp.innerHTML = ''; return }
  const id = n.id, t = vtype(n), adj = DS.adj.get(id), c = C.get(id);
  const more = c ? hiddenCount(id, prevVis) : exploreOthers(id, false).size;
  const relFirms = t === 'firm' || t === 'difc' ? [...exploreOthers(id, true).keys()].filter(o => !prevVis.has(o)).length : 0;
  const bs = bridgeScore(id);
  const chips = [`<span class="chip ref">${esc(n.ref || n.id)}</span>`, `<span class="tb t-${t}">${BADGE[t]}</span><span class="chip">${esc(TYPE_NAME[t])}</span>`];
  chips.push(`<span class="chip reg reg-${regOf(n)}">${regOf(n)}</span>`);
  if (n.status) chips.push(`<span class="chip ${isWd(n) ? 'wd' : /prohib|restrict/i.test(n.status) ? 'alert' : 'ok'}">${esc(n.status)}</span>`);
  if (n.restriction && n.type === 'individual') chips.push(`<span class="chip alert">Restricted</span>`);
  if (bs) chips.push(`<span class="chip amber">Bridge · ${bs} ${n.type === 'individual' ? 'firms' : n.type === 'difc_person' ? 'DIFC entities' : 'linked entities'}</span>`);
  let body = '';
  const kv = rows => `<dl class="kv">${rows.filter(r => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
  if (n.type === 'firm') {
    body += kv([['Firm type', esc(n.firmType)], ['Trading name', esc(n.tradingName)], ['Legal status', esc(n.legalStatus)], [n.firmType === 'Registered Auditor' ? 'Registered' : 'Licensed', esc(fmtDate(n.licensedOn))], ['Address', esc(n.address)], ['Regulator', esc(n.regulator)]]);
    if ((n.endorsements || []).length) body += `<h4>Endorsements</h4><div class="tags">${n.endorsements.map(x => `<span>${esc(x)}</span>`).join('')}</div>`;
    if ((n.activities || []).length) body += `<h4>Authorised activities · ${n.activities.length}</h4><div class="tags">${n.activities.map(x => `<span>${esc(x)}</span>`).join('')}</div>`;
    const roles = adj.filter(e => e.type === 'HOLDS_ROLE_AT' && e.target === id);
    const cur = roles.filter(e => e.status !== 'withdrawn' && roleOK(e)), wd = roles.filter(e => e.status === 'withdrawn' && roleOK(e));
    const sortR = arr => arr.sort((a, b) => rankOf(id, a.source) - rankOf(id, b.source));
    body += `<h4>Authorised Individuals · ${cur.length} current${F.withdrawn ? ' · ' + wd.length + ' withdrawn' : ''}</h4><ul class="list">${sortR(cur).map(e => rowFor(e.source, id, (e.functions || []).join(', ') + (e.from ? ' · since ' + fmtDate(e.from) : ''))).join('') || '<li class="empty">None under current filters</li>'}${F.withdrawn ? sortR(wd).map(e => rowFor(e.source, id, (e.functions || []).join(', ') + ' · ' + [fmtDate(e.from), fmtDate(e.to)].filter(Boolean).join(' – '), 'wd')).join('') : ''}</ul>`;
    const funds = adj.filter(e => e.type === 'MANAGES_FUND' && e.source === id);
    if (funds.length) body += `<h4>Funds managed · ${funds.length}</h4><ul class="list">${funds.map(e => rowFor(e.target, id)).join('')}</ul>`;
    const ag = adj.filter(e => e.type === 'APPOINTED_AGENT' && e.source === id);
    if (ag.length) body += `<h4>Appointed agent for · ${ag.length}</h4><ul class="list">${ag.map(e => rowFor(e.target, id)).join('')}</ul>`;
    const notices = adj.filter(e => e.type === 'RELATED_ENTITY' && e.basis === 'notice');
    if (notices.length) body += `<h4>Notices · ${notices.length}</h4><ul class="list">${notices.map(e => rowFor(other(e, id), id)).join('')}</ul>`;
    const pro = adj.filter(e => e.type === 'RELATED_ENTITY' && DS.nodes.get(other(e, id)).type === 'prohibited');
    if (pro.length) body += `<h4>Named in prohibition / restriction</h4><ul class="list">${pro.map(e => rowFor(other(e, id), id)).join('')}</ul>`;
    body += crossBlock(id, adj);
    const asOfficer = adj.filter(e => e.type === 'DIFC_ROLE' && e.source === id && edgeOK(e));
    if (asOfficer.length) body += `<h4>Named on DIFC entities · ${asOfficer.length}</h4><ul class="list">${asOfficer.map(e => rowFor(e.target, id, (e.roles || []).join(', ') + (e.status === 'former' ? ' · former' : ''), e.status === 'former' ? 'wd' : '')).join('')}</ul>`;
    const rel = adj.filter(e => isDerivedFirm(e) && edgeOK(e));
    if (rel.length) body += `<h4>Related firms (derived) · ${rel.length}</h4><ul class="list">${rel.sort((a, b) => (b.count || 0) - (a.count || 0)).map(e => rowFor(other(e, id), id, e.type === 'SHARED_ADDRESS' ? 'Same registered address' : `${e.count} shared officer${e.count > 1 ? 's' : ''}${e.current ? ' · ' + e.current + ' current' : ' · historical'}: ${(e.via || []).map(v => DS.nodes.get(v)?.name).filter(Boolean).slice(0, 3).join(', ')}`)).join('')}</ul>`;
  } else if (n.type === 'individual') {
    const pro = adj.filter(e => e.type === 'RELATED_ENTITY' && DS.nodes.get(other(e, id)).type === 'prohibited');
    if (pro.length) body += `<div class="alertbox"><b>Linked to a prohibition / restriction notice</b> by register reference number. Check the decision notice on the DFSA website before relying on it.</div>`;
    const roles = adj.filter(e => e.type === 'HOLDS_ROLE_AT');
    const cur = roles.filter(e => e.status !== 'withdrawn'), wd = roles.filter(e => e.status === 'withdrawn');
    body += kv([['Status', esc(n.status)], ['Firms', String(new Set(roles.map(e => e.target)).size)]]);
    body += crossBlock(id, adj);
    body += `<h4>Current roles · ${cur.length}</h4><ul class="list">${cur.map(e => rowFor(e.target, id, (e.functions || []).join(', ') + (e.from ? ' · since ' + fmtDate(e.from) : ''))).join('') || '<li class="empty">None</li>'}</ul>`;
    if (wd.length) body += `<h4>Withdrawn roles · ${wd.length}</h4><ul class="list">${wd.map(e => rowFor(e.target, id, (e.functions || []).join(', ') + ' · ' + [fmtDate(e.from), fmtDate(e.to)].filter(Boolean).join(' – '), 'wd')).join('')}</ul>`;
    if (pro.length) body += `<h4>Prohibition / restriction</h4><ul class="list">${pro.map(e => rowFor(other(e, id), id)).join('')}</ul>`;
  } else if (n.type === 'fund') {
    body += kv([['Fund type', esc(n.fundType)], ['Category', esc(n.category)], ['Origin', n.domestic ? 'Domestic (DIFC)' : 'Foreign'], ['Domicile', esc(n.domicile)], ['Passported to', esc((n.passportedTo || []).join(', '))], ['Public / private', esc(n.publicPrivate)], ['Manager regulator', esc(n.regulator)], ['Registered', esc(fmtDate(n.registeredOn))], ['Address', esc(n.address)]]);
    const mg = adj.filter(e => e.type === 'MANAGES_FUND' && e.target === id), ag = adj.filter(e => e.type === 'APPOINTED_AGENT' && e.target === id);
    const um = adj.filter(e => e.type === 'HAS_SUB_FUND' && e.target === id), sf = adj.filter(e => e.type === 'HAS_SUB_FUND' && e.source === id);
    body += `<h4>Fund manager</h4><ul class="list">${mg.map(e => rowFor(e.source, id)).join('') || '<li class="empty">Not recorded</li>'}</ul>`;
    if (ag.length) body += `<h4>Appointed agent</h4><ul class="list">${ag.map(e => rowFor(e.source, id)).join('')}</ul>`;
    if (um.length) body += `<h4>Umbrella fund</h4><ul class="list">${um.map(e => rowFor(e.source, id)).join('')}</ul>`;
    if (sf.length) body += `<h4>Sub-funds · ${sf.length}</h4><ul class="list">${sf.map(e => rowFor(e.target, id)).join('')}</ul>`;
  } else if (n.type === 'prohibited') {
    body += `<div class="alertbox"><b>${esc(n.status)}</b>${n.restriction ? ' — ' + esc(n.restriction) : ''}${n.pendingReview ? '<br>Pending review: the decision has been referred to the Financial Markets Tribunal.' : ''}</div>`;
    body += kv([['Decision ref', esc(n.decisionRef)], ['Date', esc(fmtDate(n.date))]]);
    const rel = adj.filter(e => e.type === 'RELATED_ENTITY');
    if (rel.length) body += `<h4>Linked register entries</h4><ul class="list">${rel.map(e => rowFor(other(e, id), id, e.label)).join('')}</ul>`;
  } else if (n.type === 'difc_entity') {
    body += kv([['Registered no.', esc(n.regNo)], ['Category', esc(n.category)], ['Type of licence', esc(n.licenseType)], ['Legal structure', esc(n.legalStructure)], ['Trading name', esc(n.tradingName)],
      ['Registered', esc(fmtDate(n.registeredOn))], [n.dissolvedOn ? 'Dissolved' : '', esc(fmtDate(n.dissolvedOn))], ['Licence valid to', esc(fmtDate(n.licenseValidity))], ['Financial year end', esc(n.financialYearEnd)],
      ['Incorporated in', esc(n.incorporatedIn)], ['DNFBP', esc(n.dnfbp)], ['DPO appointed', esc(n.dpoAppointed)], ['Address', esc(n.address)], ['Former names', esc((n.formerNames || []).join('; '))]]);
    if (!n.detail) body += `<p class="muted" style="margin:6px 0 0">Listing details only — open the company page on difc.com with the capture tool to add its directors, shareholders and secretary.</p>`;
    if ((n.activities || []).length) body += `<h4>Activities · ${n.activities.length}</h4><div class="tags">${n.activities.map(x => `<span>${esc(x)}</span>`).join('')}</div>`;
    body += crossBlock(id, adj);
    const rs = adj.filter(e => e.type === 'DIFC_ROLE' && e.target === id && edgeOK(e));
    const grp = new Map(); for (const e of rs.filter(e => e.status !== 'former')) for (const r of (e.roles && e.roles.length ? e.roles : ['Officer'])) { if (!grp.has(r)) grp.set(r, []); grp.get(r).push(e) }
    const order = r => { const i = ['Director', 'Shareholder', 'Secretary'].indexOf(r); return i < 0 ? 9 : i };
    for (const [r, es] of [...grp.entries()].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))) body += `<h4>${esc(r === 'Shareholder' ? 'Shareholders' : r === 'Secretary' ? 'Secretary' : r + 's')} · ${es.length}</h4><ul class="list">${es.map(e => rowFor(e.source, id)).join('')}</ul>`;
    const fr = rs.filter(e => e.status === 'former');
    if (fr.length) body += `<h4>Former officers · ${fr.length}</h4><ul class="list">${fr.map(e => rowFor(e.source, id, (e.roles || []).join(', ') + (e.to ? ' · until ' + fmtDate(e.to) : ''), 'wd')).join('')}</ul>`;
    if (!rs.length && n.detail) body += `<h4>Officers</h4><ul class="list"><li class="empty">None under current filters</li></ul>`;
    const holds = adj.filter(e => e.type === 'DIFC_ROLE' && e.source === id && edgeOK(e));
    if (holds.length) body += `<h4>Officer / shareholder of · ${holds.length}</h4><ul class="list">${holds.map(e => rowFor(e.target, id, (e.roles || []).join(', '))).join('')}</ul>`;
    const rel = adj.filter(e => isDerivedFirm(e) && edgeOK(e));
    if (rel.length) body += `<h4>Related entities (derived) · ${rel.length}</h4><ul class="list">${rel.sort((a, b) => (b.count || 0) - (a.count || 0)).map(e => rowFor(other(e, id), id, e.type === 'SHARED_ADDRESS' ? 'Same registered address' : `${e.count} shared officer${e.count > 1 ? 's' : ''} / holder${e.count > 1 ? 's' : ''}: ${(e.via || []).map(v => DS.nodes.get(v)?.name).filter(Boolean).slice(0, 3).join(', ')}`)).join('')}</ul>`;
  } else if (n.type === 'difc_person') {
    body += crossBlock(id, adj);
    const rs = adj.filter(e => e.type === 'DIFC_ROLE' && e.source === id);
    const cur = rs.filter(e => e.status !== 'former'), fr = rs.filter(e => e.status === 'former');
    body += `<h4>Current DIFC roles · ${cur.length}</h4><ul class="list">${cur.map(e => rowFor(e.target, id, (e.roles || []).join(', '))).join('') || '<li class="empty">None</li>'}</ul>`;
    if (fr.length) body += `<h4>Former DIFC roles · ${fr.length}</h4><ul class="list">${fr.map(e => rowFor(e.target, id, (e.roles || []).join(', ') + (e.to ? ' · until ' + fmtDate(e.to) : ''), 'wd')).join('')}</ul>`;
  } else if (n.type === 'notice') {
    body += kv([['Kind', esc(n.noticeKind)], ['Date', esc(fmtDate(n.date))]]);
    if (n.url && /^https:\/\//.test(n.url)) body += `<p><a class="reglink" href="${esc(n.url)}" target="_blank" rel="noopener">Open notice ↗</a></p>`;
    body += `<h4>Concerns</h4><ul class="list">${adj.map(e => rowFor(other(e, id), id)).join('')}</ul>`;
  }
  insp.innerHTML = `<div class="ih"><h3>${esc(n.name)}</h3><button class="x" id="iX" aria-label="Close">×</button></div>
   <div class="chiprow">${chips.join('')}</div>${regLink(n)}
   <div class="acts">
    <button class="b ${more ? 'mint' : 'pri'}" id="aEx">${more ? 'Explode (+' + more + ')' : 'Explode'}</button>
    ${c && kidsOf(id).length && !c.collapsed ? '<button class="b" id="aCol">Collapse</button>' : ''}
    ${t === 'firm' || t === 'difc' ? `<button class="b" id="aRel" ${relFirms ? '' : 'disabled'} title="Entities sharing officers or the registered address">Related ${t === 'difc' ? 'entities' : 'firms'}${relFirms ? ' (+' + relFirms + ')' : ''}</button>` : ''}
    <button class="b" id="aPath" title="Shortest path to another node (P)">Path to…</button>
    ${c ? '<button class="b" id="aCen">Centre</button>' : `<button class="b" id="aAdd">Add to canvas</button>`}
   </div>${body}
   ${c ? `<div class="danger"><button class="b" id="aPin">${c.pinned ? 'Unpin' : 'Pin position'}</button><button class="b dz" id="aRm">Remove from canvas</button><button class="b" id="aLink" title="Copy a link that opens this entity">Copy link</button></div>` : ''}`;
  const on = (s, f) => { const e = insp.querySelector(s); if (e) e.onclick = f };
  on('#iX', () => select(null)); on('#aEx', () => c ? explode(id) : seed(id, { explodeIt: true })); on('#aCol', () => collapse(id)); on('#aRel', () => explode(id, { derived: true }));
  on('#aPath', () => startPath(id)); on('#aCen', () => { focusId = id; centerOn(id) }); on('#aAdd', () => seed(id));
  on('#aPin', () => { c.pinned = !c.pinned; renderInspector(); persist(); toast(c.pinned ? 'Pinned (Organic layout keeps it in place)' : 'Unpinned') });
  on('#aRm', () => removeBranch(id));
  on('#aLink', async () => { const u = location.href.split('#')[0] + '#' + id; try { await navigator.clipboard.writeText(u); toast('Link copied') } catch (e) { toast(u) } });
  insp.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const g = b.dataset.go; if (prevVis.has(g)) { select(g); centerOn(g) } else { select(g) } });
  insp.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addVia(b.dataset.add, b.dataset.via));
}
// the other register's record of the same entity / person
function crossBlock(id, adj) {
  const xs = adj.filter(e => (e.type === 'SAME_ENTITY' || e.type === 'SAME_PERSON'));
  if (!xs.length) return '';
  const hidden = F.register !== 'both' || !F.derived.cross;
  const n = DS.nodes.get(id), onDifc = /^difc_/.test(n.type);
  return `<h4>${onDifc ? 'On the DFSA register' : 'On the DIFC register'}</h4><ul class="list">${xs.map(e => rowFor(other(e, id), id, e.type === 'SAME_PERSON' ? 'Likely the same person — same name, officer of the matched firm (verify)' : e.basis === 'manual' ? 'Same entity (linked manually)' : 'Same entity — matched by name (derived)', 'xreg')).join('')}</ul>${hidden ? '<p class="muted" style="margin:4px 0 0">Switch the register view to <b>Both</b> to draw this link on the canvas.</p>' : ''}`;
}
function select(id) {
  selected = id && DS.nodes.has(id) ? id : null; if (selected && prevVis.has(selected)) focusId = selected;
  for (const [nid, g] of nodeEls) if (g._exit === undefined && C.get(nid)) updateNodeEl(g, C.get(nid), prevVis);
  highlight(); refreshChrome();
  try { if (selected) history.replaceState(null, '', '#' + selected) } catch (e) { }
}

/* ================= search ================= */
const qIn = $('#q'), results = $('#results'); let resIdx = 0, resList = [];
function searchIdx(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const toks = q.split(/\s+/); const out = [];
  for (const r of DS.idx) {
    if (!toks.every(t => r.key.includes(t))) continue;
    const n = r.n; let s = 0;
    if (!regNodeOK(n.id)) continue;
    if ((n.ref || '').toLowerCase() === q || n.id.toLowerCase() === q || (n.regNo && (n.regNo === q.replace(/^#/, '')))) s += 100;
    if (n.name.toLowerCase().startsWith(q)) s += 40;
    if (n.name.toLowerCase().includes(' ' + toks[0])) s += 10;
    s += { firm: 8, difc_entity: 7, individual: 6, difc_person: 5, fund: 5, prohibited: 5, notice: 0 }[n.type] || 0;
    if (isWd(n)) s -= 3;
    out.push([s, n]);
    if (out.length > 4000) break;
  }
  return out.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, 14).map(x => x[1]);
}
function renderResults() {
  const q = qIn.value; resList = searchIdx(q); resIdx = 0;
  if (!q.trim()) return closeResults();
  results.innerHTML = resList.length ? resList.map((n, i) => { const t = vtype(n); return `<button class="res ${i === 0 ? 'on' : ''}" data-i="${i}" role="option"><span class="tb t-${t}">${BADGE[t]}</span><span><b>${esc(n.name)}</b><small>${F.register === 'both' ? `<i class="rg rg-${regOf(n)}">${regOf(n)}</i>` : ''}${esc(subline(n))}</small></span><span class="tag ${prevVis.has(n.id) ? 'on-canvas' : ''}">${prevVis.has(n.id) ? 'on canvas' : 'Enter to add'}</span></button>` }).join('') + `<p class="muted" style="margin:6px 10px">Shift+Enter adds and explodes.</p>` : `<p class="muted" style="margin:8px 10px">No match ${F.register === 'both' ? 'in this dataset' : 'on the ' + F.register + ' register — try the <b>Both</b> view'}.${F.register !== 'DFSA' && !DS.difcN ? ' No DIFC records have been added yet (Data › DIFC).' : ''}</p>`;
  results.classList.add('on'); qIn.setAttribute('aria-expanded', 'true');
  results.querySelectorAll('.res').forEach(b => b.onclick = e => { seed(resList[+b.dataset.i].id, { explodeIt: e.shiftKey }); qIn.value = ''; qIn.blur() });
}
function closeResults() { results.classList.remove('on'); qIn.setAttribute('aria-expanded', 'false') }
qIn.addEventListener('input', renderResults);
qIn.addEventListener('focus', () => { if (qIn.value.trim()) renderResults() });
qIn.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!resList.length) return; resIdx = (resIdx + (e.key === 'ArrowDown' ? 1 : -1) + resList.length) % resList.length; results.querySelectorAll('.res').forEach((b, i) => b.classList.toggle('on', i === resIdx)); results.querySelectorAll('.res')[resIdx]?.scrollIntoView({ block: 'nearest' }) }
  else if (e.key === 'Enter') { e.preventDefault(); const n = resList[resIdx]; if (n) { seed(n.id, { explodeIt: e.shiftKey }); qIn.value = ''; qIn.blur() } }
  else if (e.key === 'Escape') { qIn.value = ''; closeResults(); qIn.blur() }
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('#search')) closeResults(); if (!menu.contains(e.target) && !e.target.closest('#bData')) closeMenu(); if (!e.target.closest('#filters,#bFilters')) $('#filters').classList.remove('on'); if (!e.target.closest('#bridgePop,#bBridges')) $('#bridgePop').classList.remove('on') });

/* ================= filters UI ================= */
function renderFilters() {
  const el = $('#filters');
  const fnRows = [...FN_NAMES, 'Other'].map(f => `<label class="ck"><input type="checkbox" data-role="${esc(f)}" ${F.roles.has(f) ? 'checked' : ''}>${esc(f === 'Money Laundering Reporting Officer' ? 'MLRO' : f)}<span class="n">${DS.fnCount.get(f) || 0}</span></label>`).join('');
  const ftCount = new Map(); for (const n of DS.nodes.values()) if (n.type === 'firm') { const t = n.external ? 'External entity' : n.firmType; ftCount.set(t, (ftCount.get(t) || 0) + 1) }
  const ftRows = Nz.FIRM_TYPES.map(t => `<label class="ck"><input type="checkbox" data-ft="${esc(t)}" ${F.firmTypes.has(t) ? 'checked' : ''}>${esc(t)}<span class="n">${ftCount.get(t) || 0}</span></label>`).join('');
  const enRows = [...DS.endorse.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<label class="ck"><input type="checkbox" data-en="${esc(k)}" ${F.endorse.has(k) ? 'checked' : ''}>${esc(k)}<span class="n">${v}</span></label>`).join('');
  el.innerHTML = `<div class="mh"><h3>Filters</h3><button class="x" id="fX" aria-label="Close">×</button></div>
   <p class="muted" style="margin:2px 0 0">Applied to the canvas, explosions, bridges and paths. The layout recalculates on every change.</p>
   <h4>Role types <button id="fAllRoles">All</button></h4>
   <div class="presets"><button data-pre="board">Directors &amp; SEO</button><button data-pre="control">Control functions</button><button data-pre="noctrl">Hide Compliance / MLRO</button></div>
   <div class="cks" style="margin-top:6px">${fnRows}</div>
   <h4>Status</h4><label class="ck"><input type="checkbox" id="fWd" ${F.withdrawn ? 'checked' : ''}>Include withdrawn / former roles, individuals, firms and inactive DIFC entities</label>
   <h4>Firm type <button id="fAllFt">All</button></h4><div class="cks">${ftRows}</div>
   <h4>Endorsements <button id="fAnyEn">Any</button></h4>${enRows ? `<div class="scrollbox">${enRows}</div><p class="muted" style="margin:4px 0 0">None ticked = any endorsement.</p>` : '<p class="empty">No endorsements in this dataset.</p>'}
   <h4>Show</h4><div class="cks"><label class="ck"><input type="checkbox" data-show="fund" ${F.show.fund ? 'checked' : ''}>Funds</label><label class="ck"><input type="checkbox" data-show="notice" ${F.show.notice ? 'checked' : ''}>Notices</label><label class="ck"><input type="checkbox" data-show="prohibited" ${F.show.prohibited ? 'checked' : ''}>Prohibited / restricted</label><label class="ck"><input type="checkbox" id="fLabels" ${F.labels ? 'checked' : ''}>Link labels</label></div>
   <h4>DIFC register roles <button id="fAllDr">All</button></h4><div class="cks">${[...DIFC_ROLES, 'Other'].map(r => `<label class="ck"><input type="checkbox" data-dr="${esc(r)}" ${F.difcRoles.has(r) ? 'checked' : ''}>${esc(r === 'Other' ? 'Other officers' : r + 's')}<span class="n">${DS.dRoleCount.get(r) || 0}</span></label>`).join('')}<label class="ck"><input type="checkbox" data-show="corp" ${F.show.corp ? 'checked' : ''}>Companies as officers / shareholders</label></div>
   <h4>Derived links</h4><div class="cks"><label class="ck"><input type="checkbox" data-der="officers" ${F.derived.officers ? 'checked' : ''}>Shared officers</label><label class="ck"><input type="checkbox" data-der="address" ${F.derived.address ? 'checked' : ''}>Shared address</label><label class="ck"><input type="checkbox" data-der="cross" ${F.derived.cross ? 'checked' : ''}>DFSA ↔ DIFC matches</label></div>`;
  const apply = () => { okCache = new Map(); update({}) };
  el.querySelectorAll('[data-role]').forEach(i => i.onchange = () => { i.checked ? F.roles.add(i.dataset.role) : F.roles.delete(i.dataset.role); apply() });
  el.querySelectorAll('[data-ft]').forEach(i => i.onchange = () => { i.checked ? F.firmTypes.add(i.dataset.ft) : F.firmTypes.delete(i.dataset.ft); apply() });
  el.querySelectorAll('[data-en]').forEach(i => i.onchange = () => { i.checked ? F.endorse.add(i.dataset.en) : F.endorse.delete(i.dataset.en); apply() });
  el.querySelectorAll('[data-show]').forEach(i => i.onchange = () => { F.show[i.dataset.show] = i.checked; apply() });
  el.querySelectorAll('[data-der]').forEach(i => i.onchange = () => { F.derived[i.dataset.der] = i.checked; apply() });
  $('#fWd').onchange = e => { F.withdrawn = e.target.checked; apply() };
  $('#fLabels').onchange = e => { F.labels = e.target.checked; svg.classList.toggle('nolabels', !F.labels); persist() };
  const pre = { board: ['Licensed Director', 'Senior Executive Officer', 'Licensed Partner'], control: ['Finance Officer', 'Compliance Officer', 'Money Laundering Reporting Officer', 'Senior Executive Officer'], noctrl: [...FN_NAMES, 'Other'].filter(f => !['Compliance Officer', 'Money Laundering Reporting Officer'].includes(f)) };
  el.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { F.roles = new Set(pre[b.dataset.pre]); renderFilters(); apply() });
  $('#fAllRoles').onclick = () => { F.roles = new Set([...FN_NAMES, 'Other']); renderFilters(); apply() };
  $('#fAllFt').onclick = () => { F.firmTypes = new Set(Nz.FIRM_TYPES); renderFilters(); apply() };
  $('#fAnyEn').onclick = () => { F.endorse = new Set(); renderFilters(); apply() };
  el.querySelectorAll('[data-dr]').forEach(i => i.onchange = () => { i.checked ? F.difcRoles.add(i.dataset.dr) : F.difcRoles.delete(i.dataset.dr); apply() });
  $('#fAllDr').onclick = () => { F.difcRoles = new Set([...DIFC_ROLES, 'Other']); renderFilters(); apply() };
  $('#fX').onclick = () => el.classList.remove('on');
}
$('#bFilters').onclick = () => { const el = $('#filters'); $('#bridgePop').classList.remove('on'); if (el.classList.toggle('on')) renderFilters() };

/* ================= bridges ================= */
function topBridges() {
  const inds = [], firms = [];
  for (const n of DS.nodes.values()) { if (!nodeOK(n.id)) continue; if (n.type === 'individual' || (n.type === 'difc_person' && !n.corporate)) { const s = bridgeScore(n.id); if (s) inds.push([s, n]) } else if ((n.type === 'firm' && !n.external) || n.type === 'difc_entity') { const s = bridgeScore(n.id); if (s) firms.push([s, n]) } }
  const srt = a => a.sort((x, y) => y[0] - x[0] || x[1].name.localeCompare(y[1].name)).slice(0, 12);
  return { inds: srt(inds), firms: srt(firms), nInd: inds.length, nFirm: firms.length };
}
function renderBridgePop() {
  okCache = new Map();
  const { inds, firms, nInd, nFirm } = topBridges(); const el = $('#bridgePop');
  const row = ([s, n], unit) => `<li class="li"><span class="tb t-${vtype(n)}">${BADGE[vtype(n)]}</span><button class="go" data-seed="${esc(n.id)}"><b>${esc(n.name)}</b><small>${s} ${n.type === 'difc_person' ? 'DIFC entities' : unit}${n.ref ? ' · ' + esc(n.ref) : ''} · ${regOf(n)}</small></button><button class="add" data-seed="${esc(n.id)}" data-ex="1" title="Add and explode">+</button></li>`;
  el.innerHTML = `<div class="mh"><h3>Bridge nodes</h3><button class="x" id="bX" aria-label="Close">×</button></div>
   <label class="ck" style="margin-top:6px"><input type="checkbox" id="bOn" ${bridgesOn ? 'checked' : ''}>Highlight bridges on the canvas</label>
   <p class="muted" style="margin:4px 0 0">People with roles at 2+ firms or DIFC entities, and entities that share officers or a registered address with another — under the current filters and register view (${F.register === 'both' ? 'DFSA + DIFC' : F.register}).</p>
   <h4>People spanning most entities · ${nInd}</h4><ul class="list">${inds.map(x => row(x, 'firms')).join('') || '<li class="empty">None</li>'}</ul>
   <h4>Most connected firms / entities · ${nFirm}</h4><ul class="list">${firms.map(x => row(x, 'linked firms')).join('') || '<li class="empty">None</li>'}</ul>`;
  $('#bX').onclick = () => el.classList.remove('on');
  $('#bOn').onchange = e => { bridgesOn = e.target.checked; update({ layout: false }) };
  el.querySelectorAll('[data-seed]').forEach(b => b.onclick = () => { if (!bridgesOn) { bridgesOn = true; $('#bOn').checked = true } seed(b.dataset.seed, { explodeIt: true }) });
}
$('#bBridges').onclick = () => { const el = $('#bridgePop'); $('#filters').classList.remove('on'); if (!bridgesOn) { bridgesOn = true; update({ layout: false }) } if (el.classList.toggle('on')) renderBridgePop() };
$('#bPath').onclick = () => pathMode ? endPathMode() : startPath(selected);

/* ================= empty state & footer ================= */
function renderEmpty() {
  const el = $('#empty');
  if (prevVis.size) { el.classList.remove('on'); return }
  const { inds, firms } = topBridges();
  const pick = [...firms.slice(0, 4), ...inds.slice(0, 4)];
  const title = F.register === 'DIFC' ? 'Explore the DIFC register as a network' : F.register === 'both' ? 'Explore the DFSA and DIFC registers as one network' : 'Explore the DFSA register as a network';
  const intro = F.register === 'DIFC' ? 'Search for a DIFC entity, registered number, director or shareholder, then explode it to reveal its officers and the other entities they connect to.' : F.register === 'both' ? 'Search either register for a firm, entity, person, fund or reference number, then explode it. DIFC entities matched to their DFSA firm are joined by a blue dashed link.' : 'Search for a firm, Authorised Individual, fund or reference number to place a seed, then explode it to reveal officers, funds and the firms they connect to.';
  const noDifc = F.register !== 'DFSA' && !DS.difcN ? `<div class="alertbox info"><b>No DIFC records yet.</b> The DIFC register can't be crawled automatically (its data API is closed to crawlers), so add the entities you need: open <b>Data › DIFC capture tool</b> to record companies as you browse difc.com, or <b>Data › Add DIFC records</b> to load a capture file, CSV or pasted page text.</div>` : '';
  el.innerHTML = `<h2>${title}</h2><p>${intro}</p>${noDifc}${pick.length ? `<p class="muted" style="margin-bottom:6px">Well-connected starting points:</p><div class="chips">${pick.map(([s, n]) => `<button class="b" data-seed="${esc(n.id)}"><span class="tb t-${vtype(n)}" style="margin-right:6px">${BADGE[vtype(n)]}</span>${esc(n.name)}</button>`).join('')}</div>` : ''}`;
  el.classList.add('on');
  el.querySelectorAll('[data-seed]').forEach(b => b.onclick = () => seed(b.dataset.seed, { explodeIt: true }));
}
function renderFoot() {
  const m = DS.meta, d = m.lastUpdated ? new Date(m.lastUpdated) : null;
  const when = d && !isNaN(d) ? d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }) + ' GST' : 'unknown';
  const cnt = {}; for (const n of DS.nodes.values()) { const t = vtype(n); cnt[t] = (cnt[t] || 0) + 1 }
  const showD = F.register !== 'DIFC', showC = F.register !== 'DFSA';
  const src = [showD ? `<a href="${REGISTER}" target="_blank" rel="noopener">DFSA Public Register</a>` : '', showC ? `<a href="${DIFC_REGISTER}" target="_blank" rel="noopener">DIFC Public Register</a>` : ''].filter(Boolean).join(' and ');
  const dfsaStats = `DFSA updated <b>${esc(when)}</b> · ${cnt.firm || 0} firms · ${cnt.individual || 0} individuals · ${(cnt.fund || 0) + (cnt.pf || 0)} funds`;
  const difcStats = `DIFC: <b>${cnt.difc || 0}</b> entit${cnt.difc === 1 ? 'y' : 'ies'} added${DS.meta.difcUpdated ? ' (to ' + esc(String(DS.meta.difcUpdated).slice(0, 10)) + ')' : ''} · ${(cnt.dperson || 0)} officers${DS.localDifc ? ` · <b>${DS.localDifc}</b> from this browser` : ''}`;
  $('#foot').innerHTML = `${m.sample ? '<span class="warn">Sample data — fictitious entities for demonstration</span>' : ''}${DS.origin === 'custom' ? '<span class="warn">Custom dataset loaded</span>' : ''}<span>Source: ${src} (public information), shown for research and visualisation only — not an official record. Verify on ${[showD ? 'dfsa.ae' : '', showC ? 'difc.com' : ''].filter(Boolean).join(' / ')} before relying on it.</span><span>${[showD ? dfsaStats : '', showC ? difcStats : ''].filter(Boolean).join(' &nbsp;|&nbsp; ')}</span>`;
}

/* ================= pointer & keyboard ================= */
const pointers = new Map(); let drag = null, lastTap = null;
function zoomAt(mx, my, f) { const k = clamp(view.k * f, .1, 3.2); const wx = (mx - view.x) / view.k, wy = (my - view.y) / view.k; view.k = k; view.x = mx - wx * k; view.y = my - wy * k; applyView() }
svg.addEventListener('pointerdown', e => {
  if (e.button === 2) return; closeMenu();
  try { svg.setPointerCapture(e.pointerId) } catch (_) { }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), moved: true }; return }
  const nd = e.target.closest('.nd'), kn = e.target.closest('.kn');
  drag = { type: nd ? 'node' : 'pan', id: nd && nd.dataset.id, kn: !!kn, shift: e.shiftKey, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
});
svg.addEventListener('pointermove', e => {
  if (!drag || !pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (drag.type === 'pinch') { if (pointers.size < 2) return; const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const r = svg.getBoundingClientRect(); zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / drag.d); drag.d = d; return }
  const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
  drag.moved = true; drag.lx = e.clientX; drag.ly = e.clientY;
  if (drag.type === 'node') { const c = C.get(drag.id); if (!c || c.x == null || animRaf) return; c.x += dx / view.k; c.y += dy / view.k; paint() }
  else { svg.classList.add('panning'); view.x += dx; view.y += dy; applyView() }
});
const endPtr = e => {
  pointers.delete(e.pointerId); if (!drag) return;
  if (drag.type === 'pinch') { if (!pointers.size) drag = null; return }
  svg.classList.remove('panning'); const d = drag; drag = null; if (e.type === 'pointercancel') return;
  if (!d.moved) {
    if (d.type === 'node') {
      if (pathMode) { if (!pathA) { pathA = d.id; startPath(d.id) } else if (d.id !== pathA) runPath(pathA, d.id); return }
      if (d.shift && selected && selected !== d.id) { runPath(selected, d.id); return }
      const now = performance.now();
      if (d.kn) { toggle(d.id); lastTap = null }
      else if (lastTap && lastTap.id === d.id && now - lastTap.t < 400) { lastTap = null; toggle(d.id) }
      else { lastTap = { id: d.id, t: now }; select(d.id) }
    } else { if (pathMode) endPathMode(); else select(null) }
  } else if (d.type === 'node') { const c = C.get(d.id); if (c && layoutMode === 'force') { c.pinned = true; persist(); if (selected === d.id) renderInspector() } }
};
svg.addEventListener('pointerup', endPtr); svg.addEventListener('pointercancel', endPtr);
svg.addEventListener('dblclick', e => e.preventDefault());
svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016))) }, { passive: false });
svg.addEventListener('contextmenu', e => {
  e.preventDefault(); const nd = e.target.closest('.nd'); if (!nd) return openMenu([['Fit to view', 'F', fitView], ['Search…', '/', () => qIn.focus()]], e.clientX, e.clientY);
  const id = nd.dataset.id, n = DS.nodes.get(id), c = C.get(id); select(id);
  const more = hiddenCount(id, prevVis);
  openMenu([
    [more ? `Explode (+${more})` : 'Explode', 'E', () => explode(id)],
    kidsOf(id).length && !c.collapsed ? ['Collapse', 'X', () => collapse(id)] : null,
    n.type === 'firm' || n.type === 'difc_entity' ? ['Related ' + (n.type === 'firm' ? 'firms' : 'entities') + ' (shared officers / address)', 'R', () => explode(id, { derived: true })] : null,
    ['Shortest path to…', 'P', () => startPath(id)],
    ['Centre here', 'G', () => { focusId = id; centerOn(id) }],
    layoutMode === 'radial' ? ['Radial around this node', '', () => { focusId = id; update({ focus: id }) }] : null,
    '-', ['Remove from canvas', 'Del', () => removeBranch(id)],
  ], e.clientX, e.clientY);
});
document.addEventListener('keydown', e => {
  const typing = e.target.closest && e.target.closest('input,textarea,select');
  if (e.key === 'Escape') { if (menu.classList.contains('on')) return closeMenu(); if ($('#modal').classList.contains('on')) return closeModal(); if (pathMode) return endPathMode(); if ($('#filters').classList.contains('on')) return $('#filters').classList.remove('on'); if ($('#bridgePop').classList.contains('on')) return $('#bridgePop').classList.remove('on'); if (typing) return e.target.blur(); return select(null) }
  if ($('#modal').classList.contains('on')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return }
  if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); doRedo(); return }
  if (typing || mod || e.altKey) return;
  const s = selected, R = availRect();
  const act = { '/': () => qIn.focus(), 'f': fitView, 'g': () => centerOn(), '1': () => setLayout('force'), '2': () => setLayout('tree'), '3': () => setLayout('radial'), 'b': () => { bridgesOn = !bridgesOn; update({ layout: false }) }, 'v': () => setRegister({ DFSA: 'both', both: 'DIFC', DIFC: 'DFSA' }[F.register]), 'p': () => pathMode ? endPathMode() : startPath(s), '?': openHelp, '+': () => zoomAt(R.w / 2, R.h / 2, 1.25), '=': () => zoomAt(R.w / 2, R.h / 2, 1.25), '-': () => zoomAt(R.w / 2, R.h / 2, .8), 'l': () => { if (layoutMode === 'force') for (const c of C.values()) if (!c.pinned) { c.x = null; c.y = null } update({ fit: true, fitDelay: 540, noAnchor: true }) } };
  if (act[e.key]) { e.preventDefault(); act[e.key](); return }
  if (!s || !C.has(s)) return;
  if (e.key === 'e' || e.key === 'Enter') { e.preventDefault(); explode(s) }
  else if (e.key === 'x') collapse(s);
  else if (e.key === ' ') { e.preventDefault(); toggle(s) }
  else if (e.key === 'r') explode(s, { derived: true });
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeBranch(s) }
});
function setLayout(m) { if (m === layoutMode) return; layoutMode = m; update({ fit: true, fitDelay: 540, noAnchor: true }) }
$$('.seg button').forEach(b => b.onclick = () => setLayout(b.dataset.lay));
$('#bUndo').onclick = doUndo; $('#bRedo').onclick = doRedo;
$('#zIn').onclick = () => { const R = availRect(); zoomAt(R.w / 2, R.h / 2, 1.25) }; $('#zOut').onclick = () => { const R = availRect(); zoomAt(R.w / 2, R.h / 2, .8) };
$('#zFit').onclick = fitView; $('#zCenter').onclick = () => centerOn();

/* ================= menus, modal, toast ================= */
const menu = $('#menu');
function openMenu(items, x, y) {
  menu.innerHTML = '';
  for (const it of items) { if (!it) continue; if (it === '-') { menu.append(document.createElement('hr')); continue } if (typeof it === 'string') { const d = document.createElement('div'); d.className = 'h'; d.textContent = it; menu.append(d); continue } const b = document.createElement('button'); b.innerHTML = `<span>${esc(it[0])}</span>${it[1] ? `<kbd>${esc(it[1])}</kbd>` : ''}`; b.onclick = () => { closeMenu(); it[2]() }; menu.append(b) }
  menu.classList.add('on'); const r = menu.getBoundingClientRect(); menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px'; menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}
function closeMenu() { menu.classList.remove('on') }
let toastT = 0; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800) }
function openModal(html) { $('#card').innerHTML = html; $('#modal').classList.add('on'); $('#card').querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal); const f = $('#card').querySelector('textarea,input,button.pri'); f && f.focus() }
function closeModal() { $('#modal').classList.remove('on'); $('#card').innerHTML = '' }
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal() });
function openHelp() {
  const kb = [['/', 'Search'], ['Enter · Shift+Enter', 'Add · add and explode'], ['Double-click · E', 'Explode node'], ['X', 'Collapse'], ['R', 'Related firms'], ['P · Shift+click', 'Shortest path'], ['B', 'Toggle bridges'], ['1 2 3', 'Organic / Tree / Radial'], ['V', 'Register: DFSA → Both → DIFC'], ['F · G', 'Fit · centre'], ['Delete', 'Remove from canvas'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Esc', 'Cancel / deselect']];
  openModal(`<div class="mh"><h3>How to use</h3><button class="x" data-close>×</button></div>
  <p><b>Registers:</b> the <b>DFSA · Both · DIFC</b> switch in the toolbar shows one register on its own or both combined. In <b>Both</b>, a DIFC entity matched to its DFSA firm (same normalised name) is joined by a blue dashed <i>same entity</i> link, and its directors that match the firm's Authorised Individuals by name get a <i>same person?</i> link.</p>
  <p>Search places a <b>seed</b>. The mint <b>+N</b> badge on a node is how many register connections are not yet shown: double-click (or click the badge) to <b>explode</b> it. Firms reveal their Authorised Individuals, funds and notices; individuals reveal every firm where they hold or held a function; funds reveal their manager, appointed agent and sub-funds. <b>Related firms</b> adds firms that share officers or a registered address.</p>
  <h4 style="margin:12px 0 6px;font-size:12px;color:var(--mute)">Shortcuts</h4><div class="grid2">${kb.map(([k, v]) => `<div class="kb"><kbd>${esc(k)}</kbd><span>${esc(v)}</span></div>`).join('')}</div>
  <h4 style="margin:14px 0 6px;font-size:12px;color:var(--mute)">Links</h4>
  <p style="margin:0">Solid grey: role (labels: LD director, SEO, FO finance, CO compliance, MLRO, SM senior manager); dashed grey: withdrawn role. Green: manages fund (dotted = sub-fund). Teal dashed: appointed agent. Purple dashed: shared officers (derived). Amber dotted: same registered address (derived). Red: linked prohibition. Rose: DIFC officer / shareholder (dashed = former). Blue dashed: DFSA ↔ DIFC match (derived).</p>
  <h4 style="margin:14px 0 6px;font-size:12px;color:var(--mute)">About the data</h4><p style="margin:0">Data is taken from the public DFSA Register and normalised into a graph. Derived links are inferred (shared officers by reference number, addresses by normalised text) and can be wrong — always check the official entry, linked from each node.</p>
  <p style="margin:8px 0 0">DIFC data covers only the entities captured or imported into this project — the DIFC register's data API is closed to crawlers, so there is no automatic DIFC scraper. People on the DIFC register have no reference numbers, so they are matched across entities by name; the same name can belong to different people.</p>`);
}
$('#bHelp').onclick = openHelp;

/* ================= data menu: import / export ================= */
async function saveFile(name, data, mime) {
  if (window.__dl) { try { await window.__dl.save({ filename: name, data }); toast('Saved ' + name); return } catch (e) { if (e && e.code === 'declined') return toast('Save cancelled') } }
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Downloading ' + name);
}
function viewJSON() {
  const ids = new Set(prevVis);
  return JSON.stringify({ schema: 'dfsa-view/1', exportedAt: new Date().toISOString(), datasetUpdated: DS.meta.lastUpdated, sample: DS.meta.sample, filters: { register: F.register, roles: [...F.roles], difcRoles: [...F.difcRoles], withdrawn: F.withdrawn, firmTypes: [...F.firmTypes], endorsements: [...F.endorse] }, nodes: [...ids].map(id => ({ ...DS.nodes.get(id), x: Math.round(C.get(id).x), y: Math.round(C.get(id).y) })), edges: edgeRecs.map(r => { const { _reg, ...e } = r.e; return e }) }, null, 2);
}
function buildSVG() {
  const b = bbox(prevVis, null); if (!b) return null;
  const pad = 40, W = Math.ceil(b.x1 - b.x0 + pad * 2), H = Math.ceil(b.y1 - b.y0 + pad * 2 + 30);
  const clone = svg.cloneNode(true), src = [...svg.querySelectorAll('*')], dst = [...clone.querySelectorAll('*')];
  const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'paint-order', 'text-anchor', 'display', 'visibility'];
  for (let i = 0; i < src.length; i++) { const cs = getComputedStyle(src[i]); dst[i].setAttribute('style', props.map(p => `${p}:${cs.getPropertyValue(p)}`).join(';')); dst[i].removeAttribute('class') }
  clone.removeAttribute('class'); clone.querySelectorAll('title').forEach(t => t.remove());
  clone.querySelector('#vp').setAttribute('transform', `translate(${pad - b.x0},${pad - b.y0})`);
  clone.setAttribute('xmlns', NS); clone.setAttribute('viewBox', `0 0 ${W} ${H}`); clone.setAttribute('width', W); clone.setAttribute('height', H);
  clone.insertBefore(mk('rect', { x: 0, y: 0, width: W, height: H, fill: getComputedStyle(stage).backgroundColor }), clone.firstChild.nextSibling);
  const note = mk('text', { x: 16, y: H - 12, style: 'font:11px Inter,sans-serif;fill:#777' });
  note.textContent = `Source: ${F.register === 'DIFC' ? 'DIFC Public Register' : F.register === 'both' ? 'DFSA and DIFC Public Registers' : 'DFSA Public Register'} — DFSA data ${DS.meta.lastUpdated || ''}${DS.meta.sample ? ' (SAMPLE, fictitious)' : ''}. Not an official record.`;
  clone.append(note);
  return { str: '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone), W, H };
}
async function exportPNG() {
  const s = buildSVG(); if (!s) return toast('Nothing to export');
  const scale = Math.min(2, 8000 / Math.max(s.W, s.H)); const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.str);
  try { await img.decode() } catch (e) { return toast('Could not render PNG') }
  const cv = document.createElement('canvas'); cv.width = Math.round(s.W * scale); cv.height = Math.round(s.H * scale); const x = cv.getContext('2d'); x.scale(scale, scale); x.drawImage(img, 0, 0);
  cv.toBlob(b => b ? saveFile('dfsa-network.png', b, 'image/png') : toast('Could not render PNG'), 'image/png');
}
/* ---- Excel ---- */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const REG_LABEL = { dfsa: 'DFSA', difc: 'DIFC', both: 'DFSA + DIFC' };
// Published workbooks are built by the GitHub Action (scripts/export-excel.mjs). When this browser
// holds data the published files don't (a custom dataset or DIFC records added here) the
// workbook is generated in the browser instead, so it always matches what you see.
async function downloadWorkbook(reg) {
  const date = (DS.meta.lastUpdated || '').slice(0, 10) || 'latest';
  const fname = `${reg === 'both' ? 'dfsa-difc' : reg}-register-${date}${DS.meta.sample ? '-sample' : ''}.xlsx`;
  if (DS.origin === 'custom' || (DS.origin === 'sample' && MANIFEST && !MANIFEST.xlsxSample) || (DS.localDifc && reg !== 'dfsa')) return exportDatasetExcel(reg, fname);
  const path = (MANIFEST && MANIFEST.workbooks && MANIFEST.workbooks[reg]) || (reg === 'dfsa' ? 'data/dfsa-register.xlsx' : null);
  try {
    if (!path) throw new Error('missing');
    const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status);
    saveFile(fname, await r.blob(), XLSX_MIME);
  } catch (e) { toast('Published workbook not available here — building it in the browser'); exportDatasetExcel(reg, fname) }
}
let xlsxLib = null;
function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (xlsxLib) return xlsxLib;
  xlsxLib = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = () => { xlsxLib = null; rej(new Error('could not load the Excel library')) }; document.head.append(s) });
  return xlsxLib;
}
function entityRow(id) {
  const n = DS.nodes.get(id) || {}, t = vtype(n);
  return {
    Register: regOf(n), Type: TYPE_NAME[t], Reference: n.type === 'difc_entity' ? (n.regNo || '') : (n.ref || ''), Name: n.name, Status: n.status || '',
    'Firm type / category': n.firmType || (n.type === 'difc_entity' ? n.category : '') || '', 'Fund category': n.type === 'fund' ? n.category || '' : '', 'Fund type': n.fundType || '',
    'Legal status / structure': n.legalStatus || n.legalStructure || '', 'Licence type (DIFC)': n.licenseType || '', 'Licensed / registered': n.licensedOn || n.registeredOn || n.date || '',
    'Dissolved (DIFC)': n.dissolvedOn || '', 'Trading name': n.tradingName || '', Address: n.address || '', Endorsements: (n.endorsements || []).join('; '),
    'Financial services / activities': (n.activities || []).join('; '), Restriction: n.restriction || '', 'Bridge score': bridgeScore(id) || '',
    'Register / document URL': DS.meta.sample || n.urlGuessed ? '' : (n.url || ''),
  };
}
function linkRow(e) {
  const a = DS.nodes.get(e.source) || {}, b = DS.nodes.get(e.target) || {}, rf = n => n.type === 'difc_entity' ? '#' + n.regNo : n.ref || '';
  return {
    'From register': regOf(a), 'From ref': rf(a), From: a.name, Relationship: e.type.replace(/_/g, ' ').toLowerCase(), 'To register': regOf(b), 'To ref': rf(b), To: b.name,
    'Functions / roles': (e.functions || e.roles || []).join(', '), Status: e.status || '', From_date: e.from || '', To_date: e.to || '', Basis: e.basis || '', Derived: e.derived ? 'yes' : '', 'Shared officers': e.count || '',
  };
}
async function writeXLSX(ents, links, about, fname) {
  let X; try { toast('Preparing Excel…'); X = await loadXLSX() } catch (e) { return toast('Excel export needs internet access: ' + e.message) }
  const wb = X.utils.book_new();
  const add = (rows, name, widths) => { const ws = X.utils.json_to_sheet(rows.length ? rows : [{ '': 'No rows' }]); ws['!cols'] = widths.map(w => ({ wch: w })); if (rows.length) ws['!autofilter'] = { ref: ws['!ref'] }; X.utils.book_append_sheet(wb, ws, name) };
  add(ents.sort((a, b) => a.Register.localeCompare(b.Register) || a.Type.localeCompare(b.Type) || String(a.Name).localeCompare(String(b.Name))), 'Entities', [8, 16, 12, 42, 14, 22, 18, 14, 24, 14, 14, 12, 24, 44, 40, 50, 20, 10, 50]);
  add(links, 'Relationships', [8, 11, 38, 18, 8, 11, 38, 40, 10, 12, 12, 20, 8, 10]);
  add(about, 'About', [18, 110]);
  saveFile(fname, new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: XLSX_MIME }), XLSX_MIME);
}
function aboutRows(scope, withDfsa, withDifc, nEnt, nLink) {
  return [
    { Item: 'Scope', Value: scope },
    ...(withDfsa ? [{ Item: 'DFSA source', Value: REGISTER + ' — updated ' + (DS.meta.lastUpdated || '') }] : []),
    ...(withDifc ? [{ Item: 'DIFC source', Value: DIFC_REGISTER + ` — ${DS.difcN} entities captured or imported (not the full register)${DS.localDifc ? `, ${DS.localDifc} added in this browser` : ''}` }] : []),
    { Item: 'Exported', Value: new Date().toISOString() }, { Item: 'Entities / links', Value: `${nEnt} / ${nLink}` },
    { Item: 'Notice', Value: (DS.meta.sample ? 'SAMPLE DATA — fictitious. ' : '') + 'Research and visualisation only; not an official record. Derived links (shared officers, addresses, DFSA ↔ DIFC matches) are inferred and can be wrong.' }];
}
async function exportDatasetExcel(reg, fname) {
  const want = reg === 'both' ? null : reg.toUpperCase();
  const ids = [...DS.nodes.keys()].filter(id => { const n = DS.nodes.get(id); return !want || regOf(n) === want || (want === 'DIFC' && DS.adj.get(id).some(e => e.type === 'DIFC_ROLE' && e.source === id)) });
  const edges = DS.edges.filter(e => !want || e._reg === want);
  await writeXLSX(ids.map(entityRow), edges.map(linkRow), aboutRows(`${REG_LABEL[reg]} register${reg === 'both' ? 's' : ''} — full dataset`, reg !== 'difc', reg !== 'dfsa', ids.length, edges.length), fname);
}
async function exportViewExcel() {
  if (!prevVis.size) return toast('Nothing on the canvas to export');
  const about = aboutRows(`Current view (${F.register === 'both' ? 'DFSA + DIFC' : F.register})`, F.register !== 'DIFC', F.register !== 'DFSA', prevVis.size, edgeRecs.length);
  about.push({ Item: 'Filters', Value: `roles: ${[...F.roles].join(', ')}; DIFC roles: ${[...F.difcRoles].join(', ')}; withdrawn / former: ${F.withdrawn ? 'shown' : 'hidden'}; firm types: ${[...F.firmTypes].join(', ')}${F.endorse.size ? '; endorsements: ' + [...F.endorse].join(', ') : ''}` });
  const seed = seeds()[0]; const nm = seed ? (DS.nodes.get(seed).name || '').replace(/[^\w]+/g, '-').slice(0, 40) : 'view';
  await writeXLSX([...prevVis].map(entityRow), edgeRecs.map(r => linkRow(r.e)), about, `${F.register === 'both' ? 'dfsa-difc' : F.register.toLowerCase()}-view-${nm}.xlsx`);
}
/* ---- DIFC records added in this browser ---- */
const loadLocalDifc = () => { try { return JSON.parse(localStorage.getItem(LOCAL_DIFC) || '[]') } catch (e) { return [] } };
function withLocalDifc(g) {
  const local = loadLocalDifc(); if (!local.length) return { g, n: 0 };
  try { return { g: Nz.normalize(g, { difc: local, difcUpdated: local.map(r => r.capturedAt || '').sort().pop() || g.difcUpdated }), n: local.length } } catch (e) { console.warn(e); return { g, n: 0 } }
}
function reloadWith() {
  const snap = snapCanvas(); const { g, n } = withLocalDifc(BASE.g);
  startWith(g, BASE.origin, snap); DS.localDifc = n; refreshChrome();
}
function addDifcRecords(text, label) {
  if (!DP) return toast('DIFC parser not loaded');
  let recs; try { recs = DP.toRecords(text) } catch (e) { return toast('Could not read DIFC records: ' + e.message) }
  if (!recs.length) return toast(`No DIFC register records found in ${label}`);
  const today = new Date().toISOString().slice(0, 10);
  const merged = DP.mergeAll([...loadLocalDifc(), ...recs.map(r => ({ ...r, capturedAt: r.capturedAt || today }))]);
  try { localStorage.setItem(LOCAL_DIFC, JSON.stringify(merged)) } catch (e) { toast('Browser storage is full — records kept for this session only') }
  if (F.register === 'DFSA') { F.register = 'both'; try { localStorage.setItem(viewKey, 'both') } catch (e) { } }
  reloadWith();
  toast(`Added ${recs.length} DIFC record${recs.length > 1 ? 's' : ''} from ${label} · ${merged.length} held in this browser`);
  const first = recs.length === 1 && recs[0].regNo && DS.nodes.get('D' + recs[0].regNo);
  if (first) seed(first.id, { explodeIt: true });
}
function pasteDifc() {
  openModal(`<div class="mh"><h3>Add DIFC register records</h3><button class="x" data-close>×</button></div>
  <p class="muted" style="margin:0 0 8px">Open a company page on <a href="${DIFC_REGISTER}" target="_blank" rel="noopener">difc.com/business/public-register</a>, press <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>A</kbd> then <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd>, and paste it here — directors, shareholders, secretary and former officers are picked up. Search-result cards, a capture-tool export (JSON) or CSV with a <code>registered_number</code> column also work.</p>
  <textarea class="in" id="pdD" rows="11" placeholder="Registered #1234&#10;Example Holdings Limited&#10;Active&#10;Non - financial&#10;Entity Overview&#10;…"></textarea><div class="err" id="pdDE"></div>
  <div class="mfoot"><button class="b" data-close>Cancel</button><button class="b pri" id="pdDGo">Add to network</button></div>`);
  $('#pdDGo').onclick = () => { const t = $('#pdD').value; if (!t.trim()) { $('#pdDE').textContent = 'Paste a DIFC page first.'; return } if (!DP.toRecords(t).length) { $('#pdDE').textContent = 'No “Registered #…” entry found in that text.'; return } closeModal(); addDifcRecords(t, 'pasted text') };
}
function openCapture() {
  openModal(`<div class="mh"><h3>DIFC capture tool</h3><button class="x" data-close>×</button></div>
  <p style="margin:0 0 8px">A bookmark you click while browsing the <a href="${DIFC_REGISTER}" target="_blank" rel="noopener">DIFC Public Register</a>. It records the companies you open or search for — full company pages include directors, shareholders, secretary and former officers — and downloads them as a file for this explorer.</p>
  <p class="muted" style="margin:0 0 8px">It only reads pages you open yourself: no automatic crawling (the register's data API is closed to crawlers). To publish what you capture for everyone using this site, upload the file to <code>data/difc/</code> in the GitHub repository; the site and the DIFC / combined Excel workbooks rebuild automatically.</p>
  <div class="mfoot"><button class="b" data-close>Close</button><a class="b pri" href="difc-capture.html" target="_blank" rel="noopener">Set up the capture tool ↗</a></div>`);
}
function useData(text, label) {
  if (DP && DP.looksLikeDifc(text)) return addDifcRecords(text, label);
  let g;
  try { g = Nz.normalize(text, { lastUpdated: new Date().toISOString() }) } catch (e) { return toast('Could not read the data: ' + e.message) }
  const errs = Nz.validate(g); if (errs.length) return toast('Invalid dataset: ' + errs[0]);
  if (!g.nodes.length) return toast('No register records found in that file');
  try { localStorage.setItem('dfsa-explorer:custom-data', JSON.stringify(g)) } catch (e) { toast('Loaded for this session (too large to remember)') }
  BASE = { g, origin: 'custom' }; startWith(g, 'custom'); toast(`Loaded ${label}: ${g.nodes.length} nodes, ${g.edges.length} links`);
}
$('#fileIn').addEventListener('change', async e => { const f = e.target.files[0]; if (f) useData(await f.text(), f.name); e.target.value = '' });
$('#difcIn').addEventListener('change', async e => { for (const f of e.target.files) addDifcRecords(await f.text(), f.name); e.target.value = '' });
function pasteData() {
  openModal(`<div class="mh"><h3>Paste register data</h3><button class="x" data-close>×</button></div>
  <p class="muted" style="margin:0 0 8px">Accepts a <code>dfsa-graph.json</code>, raw register records (<code>{firms, individuals, funds, passportedFunds, prohibited}</code>) or CSV with columns such as <code>type, ref, name, firm_ref, functions, status, effective_date, withdrawal_date, address, fund_manager</code>. DIFC register text, capture files or DIFC CSV are added to the current network instead.</p>
  <textarea class="in" id="pd" rows="12" placeholder="type,ref,name,firm_ref,functions,status&#10;individual,I012345,Ms Example,F001234,Licensed Director,Authorised Individuals"></textarea><div class="err" id="pdE"></div>
  <div class="mfoot"><button class="b" data-close>Cancel</button><button class="b pri" id="pdGo">Load</button></div>`);
  $('#pdGo').onclick = () => { const t = $('#pd').value; if (!t.trim()) { $('#pdE').textContent = 'Paste something first.'; return } closeModal(); useData(t, 'pasted data') };
}
$('#bData').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); openMenu([
  'Dataset', ['Load file (JSON or CSV)…', '', () => $('#fileIn').click()], ['Paste records…', '', pasteData],
  ['Use published register data', '', () => { try { localStorage.removeItem('dfsa-explorer:custom-data') } catch (e) { } boot(true) }],
  ['Use bundled sample', '', () => boot(true, 'sample')],
  ['Download dataset (JSON)', '', () => saveFile('dfsa-graph.json', JSON.stringify({ schema: Nz.SCHEMA, lastUpdated: DS.meta.lastUpdated, difcUpdated: DS.meta.difcUpdated || undefined, sample: DS.meta.sample, nodes: [...DS.nodes.values()], edges: DS.edges.map(({ _reg, ...e }) => e) }), 'application/json')],
  '-', 'DIFC register', ['Add DIFC records (capture file, CSV, text)…', '', () => $('#difcIn').click()], ['Paste a DIFC company page…', '', pasteDifc], ['DIFC capture tool…', '', openCapture],
  DS.localDifc ? [`Download the ${DS.localDifc} DIFC record${DS.localDifc > 1 ? 's' : ''} added here`, '', () => saveFile(`difc-records-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(DP.exportFile(loadLocalDifc()), null, 1), 'application/json')] : null,
  DS.localDifc ? ['Remove DIFC records added in this browser', '', () => { try { localStorage.removeItem(LOCAL_DIFC) } catch (e) { } reloadWith(); toast('Removed DIFC records added in this browser') }] : null,
  '-', 'Excel workbook', ['DFSA register (.xlsx)', '', () => downloadWorkbook('dfsa')], ['DIFC register (.xlsx)', '', () => downloadWorkbook('difc')], ['DFSA + DIFC combined (.xlsx)', '', () => downloadWorkbook('both')], ['Current view (.xlsx)', '', exportViewExcel],
  '-', 'Export view', ['View as JSON', '', () => saveFile('dfsa-view.json', viewJSON(), 'application/json')], ['SVG image', '', () => { const s = buildSVG(); s ? saveFile('dfsa-network.svg', s.str, 'image/svg+xml') : toast('Nothing to export') }], ['PNG image', '', exportPNG],
  '-', ['Clear canvas', '', () => { mutate(() => { C.clear(); selected = null; focusId = null; PATH = null }); try { history.replaceState(null, '', location.pathname + location.search) } catch (e) { } }],
], r.left, r.bottom + 6) };

/* ================= boot ================= */
let BASE = null, MANIFEST = null;
function startWith(g, origin, snap) {
  loadDataset(g, origin);
  if (snap) { // same network with DIFC records added or removed: keep the canvas and the view
    okCache = new Map(); const keepSel = selected;
    restoreCanvas(snap, true); selected = keepSel && DS.nodes.has(keepSel) ? keepSel : null;
    update({ layout: false }); return;
  }
  C.clear(); nodeEls.forEach(el => el.remove()); nodeEls.clear(); prevVis = new Set(); selected = null; focusId = null; PATH = null; undoS.length = 0; redoS.length = 0;
  view = { x: stage.clientWidth / 2, y: stage.clientHeight / 2, k: 1 }; applyView();
  try { const v = localStorage.getItem(viewKey); if (['DFSA', 'DIFC', 'both'].includes(v)) F.register = v } catch (e) { }
  const hash = decodeURIComponent(location.hash.slice(1));
  const restored = restoreSession();
  if (hash && DS.nodes.has(hash) && !regNodeOK(hash)) F.register = 'both';
  if (hash && DS.nodes.has(hash)) { if (!C.has(hash)) C.set(hash, { id: hash, parent: null, collapsed: false, x: 0, y: 0 }); selected = hash; focusId = hash; update({ fit: true, fitDelay: 560, noAnchor: true }); if (!restored) setTimeout(() => explode(hash), 80); return }
  if (!restored && DS.meta.sample) { const s = DS.nodes.has('F900102') ? 'F900102' : [...DS.nodes.keys()][0]; C.set(s, { id: s, parent: null, collapsed: false, x: 0, y: 0 }); update({ noAnchor: true }); setTimeout(() => { explode(s); setTimeout(fitView, 600) }, 50); return }
  update({ fit: true, fitDelay: 560, noAnchor: true });
}
async function fetchJSON(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status + ' ' + url); return r.json() }
async function boot(reset, force) {
  const qs = new URLSearchParams(location.search);
  const want = force || qs.get('data');
  let g = null, origin = 'published';
  if (!want && !reset) { try { const c = localStorage.getItem('dfsa-explorer:custom-data'); if (c) { g = JSON.parse(c); origin = 'custom' } } catch (e) { } }
  let manifest = null; try { manifest = await fetchJSON('data/manifest.json') } catch (e) { }
  MANIFEST = manifest;
  if (!g && want !== 'sample' && (!manifest || manifest.graph)) { try { const d = await fetchJSON('data/dfsa-graph.json'); if (!Nz.validate(d).length && d.nodes.length) g = d } catch (e) { } }
  if (!g) { try { g = await fetchJSON('data/dfsa-sample.json'); origin = 'sample' } catch (e) { } }
  if (!g && window.DFSA_EMBEDDED) { g = window.DFSA_EMBEDDED; origin = 'sample' }
  if (!g) {
    $('#empty').innerHTML = `<h2>No dataset found</h2><p>The app could not load <code>data/dfsa-graph.json</code> or the bundled sample. If you opened <code>index.html</code> straight from disk, browsers block those requests: run <code>npm run serve</code> (or any static server), or load a file below.</p><div class="chips"><button class="b pri" id="eLoad">Load a dataset file</button><button class="b" id="ePaste">Paste records</button></div>`;
    $('#empty').classList.add('on'); $('#eLoad').onclick = () => $('#fileIn').click(); $('#ePaste').onclick = pasteData; return;
  }
  BASE = { g, origin };
  const { g: g2, n } = withLocalDifc(g);
  startWith(g2, origin); if (n) { DS.localDifc = n; refreshChrome() }
}
/* ================= register view: DFSA · Both · DIFC ================= */
function setRegister(r) {
  if (r === F.register || !['DFSA', 'DIFC', 'both'].includes(r)) return;
  F.register = r; okCache = new Map(); try { localStorage.setItem(viewKey, r) } catch (e) { }
  if (selected && !regNodeOK(selected)) selected = null;
  if (PATH && PATH.nodes.some(id => !regNodeOK(id))) PATH = null;
  update({ fit: true, fitDelay: 540, noAnchor: true });
  if ($('#filters').classList.contains('on')) renderFilters();
  if ($('#bridgePop').classList.contains('on')) renderBridgePop();
  const hidden = [...C.keys()].filter(id => !regNodeOK(id)).length;
  toast(r === 'both' ? 'Showing DFSA and DIFC registers combined' : `Showing the ${r} register only${hidden ? ` · ${hidden} node${hidden > 1 ? 's' : ''} from the other register hidden` : ''}`);
}
$$('.seg button[data-reg]').forEach(b => b.onclick = () => setRegister(b.dataset.reg));
window.addEventListener('hashchange', () => { const h = decodeURIComponent(location.hash.slice(1)); if (DS && DS.nodes.has(h) && h !== selected) seed(h) });
new ResizeObserver(() => applyView()).observe(stage);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (DS && prevVis.size) update({ layout: layoutMode === 'force' ? undefined : true }) });
if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then(d => { window.__dl = d || null }).catch(() => { });
window.DFSAExplorer = { seed, explode, collapse, select, shortestPath: (a, b) => runPath(a, b), getDataset: () => DS, setLayout, setRegister, addDifcRecords, fit: fitView };
boot();
}
