/* DFSA (and DIFC) register → graph normalizer.
   Shared by the browser app (window.DFSANormalize) and the Node scripts (require()).
   Input:  a dfsa-graph.json ({nodes, edges}), raw register records (array, or
           {firms, individuals, funds, passportedFunds, prohibited}), or CSV text.
   Output: {schema, lastUpdated, source, sample, counts, nodes, edges}            */
(function (root) {
  'use strict';
  const SCHEMA = 'dfsa-graph/1';
  const REGISTER = 'https://www.dfsa.ae/public-register/';
  const DIFC_REGISTER = 'https://www.difc.com/business/public-register';
  const DIFC_ROLE_ABBR = { Director: 'Dir', Secretary: 'Sec', Shareholder: 'SH', 'General Partner': 'GP', 'Limited Partner': 'LP', Partner: 'Ptr', Member: 'Mbr', Manager: 'Mgr', Founder: 'Fdr', 'Council Member': 'Cncl', Guardian: 'Grd', Trustee: 'Tee', 'Authorised Signatory': 'Sig', 'Beneficial Owner': 'UBO', Liquidator: 'Liq' };
  const CORP_RE = /\b(ltd|limited|llc|l\.l\.c|plc|inc|corp|corporation|company|co\.|holdings?|group|ag|s\.?a\.?|gmbh|b\.?v\.?|n\.?v\.?|spc|spv|pcc|icc|lp|llp|fund|trust|foundation|bank|capital|partners|investments?|ventures|management|pte|pjsc|psc|fze|fzco|fz-llc|sarl|s\.?p\.?a|ab|as|oy|kg|ltda|bhd|establishment)\b\.?/i;
  const normPerson = s => str(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '')
    .replace(/\b(mr|mrs|ms|miss|mx|dr|prof|sir|sheikh|shaikh|sheikha|he|his excellency|her excellency|eng|engr|hon)\b/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');

  /* ---------- vocabulary ---------- */
  const FUNCTIONS = [
    ['Licensed Director', 'LD', /licen[cs]e?d? director|^director$|^ld$/i],
    ['Senior Executive Officer', 'SEO', /senior executive officer|^seo$/i],
    ['Finance Officer', 'FO', /finance officer|^fo$/i],
    ['Compliance Officer', 'CO', /compliance officer|^co$/i],
    ['Money Laundering Reporting Officer', 'MLRO', /money laundering|^mlro$/i],
    ['Senior Manager', 'SM', /senior manager|^sm$/i],
    ['Licensed Partner', 'LP', /licen[cs]e?d? partner|^lp$/i],
    ['Audit Principal', 'AP', /audit principal|^ap$/i],
  ];
  function canonFunction(f) {
    const s = String(f == null ? '' : f).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    for (const [name, , re] of FUNCTIONS) if (re.test(s)) return name;
    return s.replace(/\b\w/g, c => c.toUpperCase());
  }
  function fnAbbr(f) {
    const hit = FUNCTIONS.find(x => x[0] === f);
    return hit ? hit[1] : String(f).split(/\s+/).map(w => w[0] || '').join('').toUpperCase();
  }
  const FIRM_TYPES = ['Authorised Firm', 'Registered Auditor', 'DNFBP', 'Authorised Market Institution', 'External entity'];
  function canonFirmType(t, hints) {
    const s = String(t || '').toLowerCase() + ' ' + String(hints || '').toLowerCase();
    if (/auditor|audit services|audit principal/.test(s)) return 'Registered Auditor';
    if (/dnfbp|designated non.?financial/.test(s)) return 'DNFBP';
    if (/market institution|\bami\b|exchange|clearing house/.test(s)) return 'Authorised Market Institution';
    if (/external/.test(s)) return 'External entity';
    return 'Authorised Firm';
  }
  function canonFundCategory(t) {
    const s = String(t || '').toLowerCase();
    if (/qualified investor|\bqif\b/.test(s)) return 'Qualified Investor Fund';
    if (/exempt/.test(s)) return 'Exempt Fund';
    if (/public/.test(s)) return 'Public Fund';
    return '';
  }

  /* ---------- helpers ---------- */
  const str = v => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
  const arr = v => Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(/\s*[;|]\s*|\s*,\s*(?=[A-Z])/).filter(Boolean);
  const slug = s => str(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const normName = s => str(s).toLowerCase().replace(/[().,'"&-]/g, ' ')
    .replace(/\b(the|limited|ltd|llc|l l c|plc|pjsc|psc|difc|branch|company|co|inc|sa|ag|fze|fzco)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const normAddr = s => str(s).toLowerCase().replace(/dubai international financial cent(re|er)/g, 'difc').replace(/\bp\.?\s*o\.?\s*box\s*\d+/g, ' ').replace(/[.,#:;()\-\/]/g, ' ')
    .replace(/\b(dubai|uae|u a e|united arab emirates)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const refRe = { firm: /^F\d{5,7}$/i, individual: /^I\d{5,7}$/i, fund: /^C\d{5,7}[A-Z]{0,2}$/i };
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function isoDate(v) {
    const s = str(v); if (!s) return '';
    let m = s.match(/^(\d{1,2})[-\s\/]([A-Za-z]{3})[A-Za-z]*[-\s\/](\d{4})$/);
    if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return s;
  }
  function noticeKindOf(t) {
    t = String(t || '').replace(/[_-]+/g, ' ').toLowerCase();
    if (/enforceable undertaking/.test(t)) return 'Enforceable Undertaking';
    if (/settlement/.test(t)) return 'Settlement Notice';
    if (/final notice/.test(t)) return 'Final Notice';
    if (/decision notice|\bdn\b/.test(t)) return 'Decision Notice';
    if (/waiver/.test(t)) return 'Waiver Notice';
    if (/modification/.test(t)) return 'Modification Notice';
    if (/censure/.test(t)) return 'Censure';
    if (/restriction/.test(t)) return 'Restriction';
    if (/\bfine\b|penalt/.test(t)) return 'Fine';
    return '';
  }
  const isWithdrawn = s => /withdrawn|inactive|cancel|revoked|former|ceased|expired/i.test(str(s));

  /* ---------- CSV ---------- */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c; continue }
      if (c === '"') q = true;
      else if (c === ',' || c === '\t') { row.push(cell); cell = '' }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row) }
    const nonEmpty = rows.filter(r => r.some(x => str(x)));
    if (nonEmpty.length < 2) return [];
    const head = nonEmpty[0].map(h => str(h).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
    return nonEmpty.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, str(r[i])])));
  }
  const pick = (o, ...keys) => { for (const k of keys) if (o[k] != null && str(o[k]) !== '') return o[k]; return '' };
  function csvRowToRecord(r) {
    if (root.DIFCParse && root.DIFCParse.isDifcRow(r)) return root.DIFCParse.fromCSVRow(r);
    const ref = str(pick(r, 'ref', 'reference', 'reference_number', 'dfsa_reference_number', 'dfsa_ref', 'id'));
    let kind = str(pick(r, 'kind', 'type', 'entity_type', 'record_type')).toLowerCase();
    if (/individual|person/.test(kind)) kind = 'individual';
    else if (/passport/.test(kind)) kind = 'passported_fund';
    else if (/fund/.test(kind)) kind = 'fund';
    else if (/prohibit|restrict/.test(kind)) kind = 'prohibited';
    else if (/firm|auditor|dnfbp|company|institution/.test(kind)) kind = 'firm';
    else kind = refRe.individual.test(ref) ? 'individual' : refRe.fund.test(ref) ? 'fund' : 'firm';
    const rec = {
      kind, ref, name: pick(r, 'name', 'legal_name', 'full_name', 'individual_name', 'fund_name', 'firm_name_legal'),
      tradingName: pick(r, 'trading_name'), firmType: pick(r, 'firm_type', 'type_of_firm'), legalStatus: pick(r, 'legal_status'),
      licensedOn: pick(r, 'licensing_date', 'date_of_licence', 'date_of_license', 'licensed_on', 'date_of_registration'),
      address: pick(r, 'address', 'registered_address'), endorsements: arr(pick(r, 'endorsements')), activities: arr(pick(r, 'activities', 'financial_services', 'authorised_activities')),
      status: pick(r, 'status', 'authorisation_status', 'individual_type'), fundType: pick(r, 'fund_type'), category: pick(r, 'fund_category', 'category'),
      domicile: pick(r, 'domicile', 'jurisdiction'), managerRef: pick(r, 'manager_ref', 'fund_manager_ref'), managerName: pick(r, 'fund_manager', 'manager', 'manager_name'),
      appointedAgent: pick(r, 'appointed_agent', 'agent'), parentRef: pick(r, 'parent_ref', 'umbrella_ref', 'umbrella_fund_ref'), url: pick(r, 'url', 'register_url'),
      decisionRef: pick(r, 'decision_notice', 'decision_ref'), restriction: pick(r, 'restriction', 'regulatory_status'),
    };
    const firmRef = str(pick(r, 'firm_ref', 'firm_reference', 'firm_reference_number')), firmName = str(pick(r, 'firm_name', 'firm'));
    if (kind === 'individual' && (firmRef || firmName)) rec.roles = [{ firmRef, firmName, functions: arr(pick(r, 'functions', 'function', 'role', 'roles')), status: pick(r, 'role_status', 'status'), from: pick(r, 'effective_date', 'from', 'start_date'), to: pick(r, 'withdrawal_date', 'to', 'end_date') }];
    return rec;
  }

  /* ---------- core ---------- */
  function normalize(input, opts) {
    opts = opts || {};
    if (typeof input === 'string') {
      const t = input.trim();
      if (/^[\[{]/.test(t)) input = JSON.parse(t);
      else input = parseCSV(t).map(csvRowToRecord);
    }
    const meta = { lastUpdated: opts.lastUpdated || null, source: REGISTER, sample: !!opts.sample, notes: opts.notes || '' };
    let records = [];
    if (input && Array.isArray(input.nodes) && Array.isArray(input.edges)) return rebuildGraph(input, opts);
    if (Array.isArray(input)) records = input;
    else if (input && typeof input === 'object') {
      if (input.lastUpdated) meta.lastUpdated = input.lastUpdated;
      if (input.sample) meta.sample = true;
      if (input.notes) meta.notes = input.notes;
      const groups = { firms: 'firm', individuals: 'individual', funds: 'fund', passportedFunds: 'passported_fund', passported_funds: 'passported_fund', prohibited: 'prohibited', prohibitedIndividuals: 'prohibited', notices: 'notice', difcEntities: 'difc_entity' };
      for (const [k, kind] of Object.entries(groups)) for (const r of input[k] || []) records.push({ kind, ...r });
      if (input.schema === 'difc-records/1') for (const r of input.entities || []) records.push({ kind: 'difc_entity', ...r });
      if (input.difcUpdated) meta.difcUpdated = input.difcUpdated;
    }
    if (Array.isArray(opts.difc)) records.push(...opts.difc.map(r => ({ kind: 'difc_entity', ...r })));
    if (opts.difcUpdated) meta.difcUpdated = opts.difcUpdated;
    const G = new Builder(meta);
    // nodes first, then relationships (so name resolution sees every firm)
    for (const r of records) G.addRecordNode(r);
    for (const r of records) G.addRecordEdges(r);
    return G.finish(opts);
  }

  function rebuildGraph(g, opts) {
    const meta = { lastUpdated: g.lastUpdated || opts.lastUpdated || null, source: g.source || REGISTER, sample: !!(g.sample || opts.sample), notes: g.notes || '', difcUpdated: opts.difcUpdated || g.difcUpdated || null };
    const B = new Builder(meta);
    // replaceDifc: the DIFC side is rebuilt from opts.difc (the build does this so links stay current)
    const dropDifc = !!opts.replaceDifc, isDifc = n => n && /^difc_/.test(n.type);
    const dropped = new Set();
    for (const n of g.nodes) {
      if (!n || !n.id) continue;
      if (dropDifc && isDifc(n)) { dropped.add(n.id); continue }
      if (!(n.type === 'prohibited' && /^(name|status|date)( of)?\b/i.test(String(n.name || '')))) B.putNode({ ...n });
    }
    for (const e of g.edges) if (e && !e.derived && e.source && e.target && !dropped.has(e.source) && !dropped.has(e.target) && !(dropDifc && e.type === 'DIFC_ROLE')) {
      const x = { ...e }; if (Array.isArray(x.functions)) x.functions = [...new Set(x.functions.map(canonFunction).filter(Boolean))];
      if (x.basis === 'notice') { const nt = B.nodes.get(x.target), f = B.nodes.get(x.source);
        if (nt && f && normName(nt.name) === normName(f.name)) { const k = noticeKindOf(decodeURIComponent(String(nt.url || '').split('/').pop() || '')) || nt.noticeKind || 'Regulatory action'; nt.noticeKind = k; nt.name = k + (nt.date ? ' (' + nt.date.slice(0, 4) + ')' : ''); x.label = k.toLowerCase() } }
      B.putEdge(x);
    }
    if (Array.isArray(opts.difc) && opts.difc.length) {
      const recs = opts.difc.map(r => ({ kind: 'difc_entity', ...r }));
      for (const r of recs) B.addRecordNode(r);
      for (const r of recs) B.addRecordEdges(r);
    }
    return B.finish(opts);
  }

  function Builder(meta) {
    this.meta = meta; this.nodes = new Map(); this.edges = new Map(); this.byName = new Map(); this.difcByName = new Map();
  }
  Builder.prototype.putNode = function (n) {
    const ex = this.nodes.get(n.id);
    if (ex) {
      // a full DIFC company page replaces an earlier listing-only record of the same entity
      if (n.type === 'difc_entity' && n.detail && !ex.detail) for (const [k, v] of Object.entries(n)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) ex[k] = v;
      for (const [k, v] of Object.entries(n)) {
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
        if (typeof v === 'boolean' && k !== 'stub' && k !== 'domestic') ex[k] = !!ex[k] || v;
        else if (Array.isArray(ex[k]) && Array.isArray(v)) ex[k] = [...new Set([...ex[k], ...v])];
        else if (ex[k] == null || ex[k] === '' || (ex.stub && k !== 'stub')) ex[k] = v;
      }
      if (!n.stub) delete ex.stub;
      return ex;
    }
    this.nodes.set(n.id, n);
    if (n.type === 'difc_entity') for (const nm of [n.name, n.tradingName]) { const k = normName(nm); if (k && !this.difcByName.has(k)) this.difcByName.set(k, n.id) }
    if (n.name && (n.type === 'firm')) { const k = normName(n.name); if (k && !this.byName.has(k)) this.byName.set(k, n.id) }
    if (n.tradingName && n.type === 'firm') { const k = normName(n.tradingName); if (k && !this.byName.has(k)) this.byName.set(k, n.id) }
    return n;
  };
  Builder.prototype.putEdge = function (e) {
    const key = e.type === 'HOLDS_ROLE_AT' || e.type === 'MANAGES_FUND' || e.type === 'HAS_SUB_FUND' || e.type === 'APPOINTED_AGENT' || e.type === 'DIFC_ROLE'
      ? e.type + '|' + e.source + '|' + e.target : e.type + '|' + e.source + '|' + e.target + '|' + (e.basis || '') + '|' + (e.label || '');
    const ex = this.edges.get(key);
    if (ex) {
      if (e.functions) ex.functions = [...new Set([...(ex.functions || []), ...e.functions])];
      if (e.roles) ex.roles = [...new Set([...(ex.roles || []), ...e.roles])];
      if (e.status === 'current') ex.status = 'current';
      if (e.from && (!ex.from || e.from < ex.from)) ex.from = e.from;
      if (e.to && ex.status !== 'current' && (!ex.to || e.to > ex.to)) ex.to = e.to;
      if (ex.status === 'current') ex.to = '';
      return ex;
    }
    e.id = e.id || 'e' + (this.edges.size + 1).toString(36);
    this.edges.set(key, e); return e;
  };
  Builder.prototype.resolveFirm = function (ref, name, createExternal, extra) {
    ref = str(ref).toUpperCase();
    if (!ref && name) { const m = str(name).match(/\b(F\d{6})\b/i); if (m) { ref = m[1].toUpperCase(); name = str(name).replace(m[0], '').replace(/^[\s\-–(),]+|[\s\-–(),]+$/g, '').replace(/\(\s*\)/g, '').trim() } }
    if (ref && this.nodes.has(ref)) return ref;
    if (ref && refRe.firm.test(ref)) { this.putNode({ id: ref, type: 'firm', ref, name: str(name) || ref, firmType: 'Authorised Firm', stub: true }); if (name) this.byName.set(normName(name), ref); return ref }
    const k = normName(name); if (!k) return null;
    if (this.byName.has(k)) return this.byName.get(k);
    if (!createExternal) return null;
    const id = 'X-' + slug(name);
    this.putNode({ id, type: 'firm', name: str(name), firmType: 'External entity', external: true, ...(extra || {}) });
    this.byName.set(k, id); return id;
  };
  Builder.prototype.addRecordNode = function (r) {
    if (!r || typeof r !== 'object') return;
    const kind = str(r.kind || r.type).toLowerCase().replace(/\s+/g, '_');
    const ref = str(r.ref || r.reference || r.dfsaRef).toUpperCase();
    const name = str(r.name || r.legalName);
    if (kind === 'firm' || (!kind && refRe.firm.test(ref))) {
      if (!ref && !name) return;
      const id = ref || 'X-' + slug(name);
      r._id = id;
      this.putNode({
        id, type: 'firm', ref: ref || '', name: name || ref, tradingName: str(r.tradingName), legalStatus: str(r.legalStatus),
        firmType: canonFirmType(r.firmType, (r.activities || []).join(' ') + ' ' + (r.hints || '')), licensedOn: isoDate(r.licensedOn || r.dateOfLicence || r.registeredOn),
        address: str(r.address), endorsements: (r.endorsements || []).map(str).filter(Boolean), activities: (r.activities || []).map(str).filter(Boolean),
        regulatoryActions: (r.regulatoryActions || []).filter(Boolean), status: isWithdrawn(r.status) ? 'Withdrawn' : (str(r.status) || 'Active'),
        url: str(r.url) || (ref ? REGISTER + 'firms/' + slug(name) : ''), urlGuessed: !str(r.url), external: !ref,
      });
    } else if (kind === 'individual' || (!kind && refRe.individual.test(ref))) {
      if (!ref && !name) return;
      const id = ref || 'IX-' + slug(name); r._id = id;
      this.putNode({ id, type: 'individual', ref, name: name || ref, status: isWithdrawn(r.status) ? 'Withdrawn' : (str(r.status) ? 'Authorised' : ''), restriction: str(r.restriction), url: str(r.url) || (ref ? REGISTER + 'individuals/' + slug(name) : ''), urlGuessed: !str(r.url) });
    } else if (kind === 'fund' || kind === 'passported_fund' || (!kind && refRe.fund.test(ref))) {
      const passported = kind === 'passported_fund' || !!r.appointedAgent || !!(r.passportedTo && r.passportedTo.length);
      const id = ref || 'PF-' + (str(r.sourceId) || slug(name)); r._id = id;
      if (!name && !ref) return;
      const fundType = str(r.fundType);
      this.putNode({
        id, type: 'fund', ref, name: name || ref, fundType: fundType || (passported ? 'Passported Fund' : ''), category: canonFundCategory(r.category || r.fundCategory || ''),
        passported, domestic: r.domestic != null ? !!r.domestic : !!ref, domicile: str(r.domicile) || (ref ? 'DIFC' : ''), publicPrivate: str(r.publicPrivate),
        passportedTo: (Array.isArray(r.passportedTo) ? r.passportedTo : arr(r.passportedTo)).map(str), regulator: str(r.managerRegulator),
        address: str(r.address), registeredOn: isoDate(r.registeredOn || r.startDate), status: str(r.status) || 'Active',
        url: str(r.url) || (passported && r.sourceId ? REGISTER + 'passport-funds/' + r.sourceId : ref ? REGISTER + 'funds' : ''),
      });
    } else if (kind === 'prohibited') {
      if (!name || /^(name|status|date)( of)?\b/i.test(name)) return; // listing column headers, not people
      const id = 'P-' + slug(name + ' ' + (str(r.date) || str(r.decisionRef))).slice(0, 80); r._id = id;
      this.putNode({ id, type: 'prohibited', name, status: str(r.status) || 'Prohibited', restriction: str(r.restriction), decisionRef: str(r.decisionRef), date: isoDate(r.date), pendingReview: !!r.pendingReview, individualRef: str(r.individualRef).toUpperCase(), url: str(r.url) || REGISTER + 'prohibited-individuals' });
    } else if (kind === 'difc_entity') {
      const regNo = str(r.regNo || r.registeredNumber).replace(/^#/, '');
      if (!regNo && !name) return;
      const id = regNo ? 'D' + regNo : 'DX-' + slug(name); r._id = id;
      const status = str(r.status) || 'Active';
      this.putNode({
        id, type: 'difc_entity', ref: regNo ? '#' + regNo : '', regNo, name: name || '#' + regNo, tradingName: str(r.tradingName), status, inactive: !/^active$/i.test(status),
        category: str(r.category), licenseType: str(r.licenseType), legalStructure: str(r.legalStructure), activities: (r.activities || []).map(str).filter(Boolean),
        address: str(r.address), registeredOn: isoDate(r.registeredOn), dissolvedOn: isoDate(r.dissolvedOn), licenseValidity: isoDate(r.licenseValidity),
        financialYearEnd: str(r.financialYearEnd), incorporatedIn: str(r.incorporatedIn), dnfbp: str(r.dnfbp), dpoAppointed: str(r.dpoAppointed),
        formerNames: (r.formerNames || []).map(str).filter(Boolean), formerAddresses: (r.formerAddresses || []).map(str).filter(Boolean),
        natureOfBusiness: str(r.natureOfBusiness), website: str(r.website), detail: !!r.detail,
        url: str(r.url) || DIFC_REGISTER, urlGuessed: !str(r.url),
      });
    } else if (kind === 'notice') {
      const id = 'N-' + slug((r.firmRef || '') + ' ' + (r.title || name)).slice(0, 60); r._id = id;
      this.putNode({ id, type: 'notice', name: str(r.title || name), noticeKind: str(r.noticeKind || r.category) || 'Notice', date: isoDate(r.date), url: str(r.url) });
    }
  };
  Builder.prototype.addRecordEdges = function (r) {
    const id = r && r._id; if (!id || !this.nodes.has(id)) return;
    const n = this.nodes.get(id);
    if (n.type === 'firm') {
      for (const p of r.individuals || []) {
        const iref = str(p.ref).toUpperCase(); const iname = str(p.name);
        if (!iref && !iname) continue;
        const iid = iref || 'IX-' + slug(iname);
        this.putNode({ id: iid, type: 'individual', ref: iref, name: iname || iref, url: str(p.url) || (iref ? REGISTER + 'individuals/' + slug(iname) : ''), urlGuessed: !str(p.url) });
        this.role(iid, id, p);
      }
      for (const nt of r.notices || []) {
        if (!nt || !(nt.title || nt.name || nt.url)) continue;
        const kind = noticeKindOf((nt.category || '') + ' ' + (nt.title || '') + ' ' + decodeURIComponent(str(nt.url).split('/').pop() || '')) || str(nt.kind || nt.noticeKind) || 'Regulatory action';
        let title = str(nt.title || nt.name);
        if (!title || normName(title) === normName(n.name) || normName(n.name).startsWith(normName(title)) || normName(title).startsWith(normName(n.name))) title = kind + (nt.date ? ' (' + isoDate(nt.date).slice(0, 4) + ')' : '');
        const nid = 'N-' + slug(id + ' ' + title + ' ' + (str(nt.url).split('/').pop() || '')).slice(0, 80);
        this.putNode({ id: nid, type: 'notice', name: title, noticeKind: kind, date: isoDate(nt.date), url: str(nt.url) });
        this.putEdge({ type: 'RELATED_ENTITY', source: id, target: nid, basis: 'notice', label: kind.toLowerCase() });
      }
      for (const f of r.funds || []) { const fid = str(f.ref || f).toUpperCase(); if (refRe.fund.test(fid)) { this.putNode({ id: fid, type: 'fund', ref: fid, name: str(f.name) || fid }); this.putEdge({ type: 'MANAGES_FUND', source: id, target: fid, label: 'manages' }) } }
    } else if (n.type === 'individual') {
      for (const p of r.roles || []) {
        const fid = this.resolveFirm(p.firmRef, p.firmName, true, { firmType: 'External entity' });
        if (fid) this.role(id, fid, p);
      }
    } else if (n.type === 'fund') {
      if (r.managerRef || r.managerName) {
        const fid = this.resolveFirm(r.managerRef, r.managerName, true, { address: str(r.managerAddress), regulator: str(r.managerRegulator) });
        if (fid) this.putEdge({ type: 'MANAGES_FUND', source: fid, target: id, label: 'manages' });
      }
      if (r.appointedAgent) {
        const aid = this.resolveFirm(r.appointedAgentRef, r.appointedAgent, true);
        if (aid) this.putEdge({ type: 'APPOINTED_AGENT', source: aid, target: id, label: 'appointed agent' });
      }
      let parent = str(r.parentRef).toUpperCase();
      if (!parent && n.ref) { const m = n.ref.match(/^(C\d{5,7})[A-Z]{1,2}$/); if (m) parent = m[1] }
      if (parent && parent !== id) {
        if (!this.nodes.has(parent)) this.putNode({ id: parent, type: 'fund', ref: parent, name: str(r.parentName) || parent, fundType: 'Umbrella Fund', domestic: true, domicile: 'DIFC', stub: true });
        this.putEdge({ type: 'HAS_SUB_FUND', source: parent, target: id, label: 'sub-fund' });
        if (!n.fundType) n.fundType = 'Sub Fund';
      }
      for (const s of r.subFunds || []) { const sid = str(s.ref || s).toUpperCase(); if (sid) { this.putNode({ id: sid, type: 'fund', ref: sid, name: str(s.name) || sid, fundType: 'Sub Fund', domestic: true }); this.putEdge({ type: 'HAS_SUB_FUND', source: id, target: sid, label: 'sub-fund' }) } }
    } else if (n.type === 'difc_entity') {
      const self = normName(n.name);
      for (const o of r.officers || []) {
        const nm = str(o && o.name); if (!nm) continue;
        const k = normName(nm);
        if (k && (k === self || k === normName(n.tradingName))) continue; // e.g. a branch listing its own parent company under itself
        let pid = null;
        if (CORP_RE.test(nm)) {
          pid = (k && this.difcByName.get(k)) || null;
          if (!pid && k && this.byName.has(k)) pid = this.byName.get(k);
          if (!pid) { pid = 'DC-' + slug(nm).slice(0, 70); this.putNode({ id: pid, type: 'difc_person', corporate: true, name: nm }) }
        } else {
          const pk = normPerson(nm); if (!pk) continue;
          pid = 'DP-' + slug(pk).slice(0, 70);
          this.putNode({ id: pid, type: 'difc_person', name: nm });
        }
        if (pid === id) continue;
        const former = /former|ceased|resigned/i.test(str(o.status)) || !!str(o.to);
        this.putEdge({ type: 'DIFC_ROLE', source: pid, target: id, roles: [str(o.role) || 'Officer'], status: former ? 'former' : 'current', to: former ? isoDate(o.to) : '', from: isoDate(o.from) });
      }
      const dref = str(r.dfsaRef).toUpperCase();
      if (dref && this.nodes.has(dref)) this.putEdge({ type: 'SAME_ENTITY', source: id, target: dref, basis: 'manual', label: 'same entity' });
    } else if (n.type === 'prohibited') {
      if (n.individualRef && this.nodes.has(n.individualRef)) {
        this.putEdge({ type: 'RELATED_ENTITY', source: id, target: n.individualRef, basis: 'register reference', label: 'same person (ref)' });
        this.nodes.get(n.individualRef).restriction = this.nodes.get(n.individualRef).restriction || n.status;
      }
      for (const f of r.firms || []) { const fid = this.resolveFirm(f.ref, f.name, false); if (fid) this.putEdge({ type: 'RELATED_ENTITY', source: id, target: fid, basis: 'decision notice', label: 'named in notice' }) }
    }
  };
  Builder.prototype.role = function (iid, fid, p) {
    const fns = (Array.isArray(p.functions) ? p.functions : arr(p.functions)).map(canonFunction).filter(Boolean);
    const withdrawn = isWithdrawn(p.status) || !!str(p.to || p.withdrawalDate);
    this.putEdge({ type: 'HOLDS_ROLE_AT', source: iid, target: fid, functions: fns, status: withdrawn ? 'withdrawn' : 'current', from: isoDate(p.from || p.effectiveDate), to: withdrawn ? isoDate(p.to || p.withdrawalDate) : '' });
  };
  Builder.prototype.finish = function (opts) {
    // individual status from roles
    const roleEdges = [...this.edges.values()].filter(e => e.type === 'HOLDS_ROLE_AT');
    const byInd = new Map();
    for (const e of roleEdges) { if (!byInd.has(e.source)) byInd.set(e.source, []); byInd.get(e.source).push(e) }
    for (const n of this.nodes.values()) {
      if (n.type === 'individual' && !n.status) n.status = (byInd.get(n.id) || []).some(e => e.status === 'current') ? 'Authorised' : (byInd.has(n.id) ? 'Withdrawn' : 'Authorised');
      if (n.type === 'firm' && n.firmType === 'Authorised Firm' && (byInd.get('_') || 0)) { /* noop */ }
    }
    for (const e of roleEdges) { e.label = (e.functions || []).map(fnAbbr).join(' · ') || 'role'; }
    const difcRoles = [...this.edges.values()].filter(e => e.type === 'DIFC_ROLE');
    for (const e of difcRoles) e.label = (e.roles || []).map(r => DIFC_ROLE_ABBR[r] || r.split(/\s+/).map(w => w[0]).join('')).join(' · ') || 'officer';
    for (const n of this.nodes.values()) n.register = /^difc_/.test(n.type) ? 'DIFC' : 'DFSA';
    // ---- cross-register: same legal entity (exact normalised name or trading name; one DFSA candidate only) ----
    const dfsaByName = new Map();
    for (const n of this.nodes.values()) if (n.type === 'firm') for (const nm of [n.name, n.tradingName]) { const k = normName(nm); if (k.length < 4) continue; if (!dfsaByName.has(k)) dfsaByName.set(k, new Set()); dfsaByName.get(k).add(n.id) }
    const manual = new Set([...this.edges.values()].filter(e => e.type === 'SAME_ENTITY').map(e => e.source));
    const sameEnt = new Map(); // difc id → dfsa id
    for (const e of this.edges.values()) if (e.type === 'SAME_ENTITY') sameEnt.set(e.source, e.target);
    for (const n of this.nodes.values()) {
      if (n.type !== 'difc_entity' || manual.has(n.id)) continue;
      const c = new Set(); for (const nm of [n.name, n.tradingName, ...(n.tradingName ? n.tradingName.split(/\s*;\s*/) : [])]) { const k = normName(nm); if (k.length >= 4) for (const x of dfsaByName.get(k) || []) c.add(x) }
      if (c.size !== 1) continue;
      const fid = [...c][0]; sameEnt.set(n.id, fid);
      this.putEdge({ type: 'SAME_ENTITY', source: n.id, target: fid, basis: 'name match', label: 'same entity', derived: true });
    }
    // ---- cross-register: likely the same person (same name AND officer of the matched entity) ----
    const rolesAt = new Map(); for (const e of roleEdges) { if (!rolesAt.has(e.target)) rolesAt.set(e.target, []); rolesAt.get(e.target).push(e.source) }
    for (const e of difcRoles) {
      const p = this.nodes.get(e.source); if (!p || p.type !== 'difc_person' || p.corporate) continue;
      const fid = sameEnt.get(e.target); if (!fid) continue;
      const pk = normPerson(p.name);
      for (const iid of rolesAt.get(fid) || []) { const ind = this.nodes.get(iid); if (ind && normPerson(ind.name) === pk) this.putEdge({ type: 'SAME_PERSON', source: p.id, target: iid, basis: 'name + linked firm', label: 'same person?', derived: true }) }
    }
    // auditors: Audit Principal roles imply Registered Auditor
    for (const e of roleEdges) if ((e.functions || []).includes('Audit Principal')) { const f = this.nodes.get(e.target); if (f && f.firmType === 'Authorised Firm') f.firmType = 'Registered Auditor' }
    for (const e of this.edges.values()) if (e.type === 'HAS_SUB_FUND') { const p = this.nodes.get(e.source), c = this.nodes.get(e.target); if (p && c && !c.category && p.category) c.category = p.category }
    // ---- derived: shared officers ----
    const firmsOf = new Map();
    for (const e of [...roleEdges, ...difcRoles]) { const f = this.nodes.get(e.target); if (!f || (f.type !== 'firm' && f.type !== 'difc_entity')) continue; if (!firmsOf.has(e.source)) firmsOf.set(e.source, new Map()); const fm = firmsOf.get(e.source); fm.set(e.target, fm.get(e.target) || e.status === 'current') }
    const pairs = new Map();
    for (const [iid, fm] of firmsOf) {
      const fs = [...fm.keys()].sort(); if (fs.length < 2 || fs.length > 40) continue;
      for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
        const k = fs[i] + '|' + fs[j]; if (!pairs.has(k)) pairs.set(k, { total: 0, current: 0, via: [] });
        const p = pairs.get(k); p.total++; if (fm.get(fs[i]) && fm.get(fs[j])) p.current++; if (p.via.length < 12) p.via.push(iid);
      }
    }
    for (const [k, p] of pairs) { const [a, b] = k.split('|'); this.putEdge({ type: 'RELATED_ENTITY', source: a, target: b, basis: 'shared officers', count: p.total, current: p.current, via: p.via, label: p.total + ' shared officer' + (p.total > 1 ? 's' : ''), derived: true }) }
    // ---- derived: shared registered address ----
    const byAddr = new Map();
    for (const n of this.nodes.values()) if ((n.type === 'firm' || n.type === 'difc_entity') && n.address) { const k = normAddr(n.address); if (k.length < 8) continue; if (!byAddr.has(k)) byAddr.set(k, []); byAddr.get(k).push(n.id) }
    const maxGroup = (opts && opts.maxAddressGroup) || 8;
    const same = (a, b) => sameEnt.get(a) === b || sameEnt.get(b) === a;
    for (const ids of byAddr.values()) {
      if (ids.length < 2 || ids.length > maxGroup) continue; ids.sort();
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (!same(ids[i], ids[j])) this.putEdge({ type: 'SHARED_ADDRESS', source: ids[i], target: ids[j], basis: 'registered address', label: 'same address', derived: true });
    }
    // ---- output ----
    const nodes = [...this.nodes.values()].map(n => { const o = {}; for (const [k, v] of Object.entries(n)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length) && k[0] !== '_') o[k] = v; return o });
    const edges = [...this.edges.values()].filter(e => this.nodes.has(e.source) && this.nodes.has(e.target) && e.source !== e.target)
      .map((e, i) => { const o = { id: 'e' + (i + 1).toString(36) }; for (const [k, v] of Object.entries(e)) if (k !== 'id' && v != null && v !== '' && !(Array.isArray(v) && !v.length)) o[k] = v; return o });
    const counts = {};
    for (const n of nodes) { const k = n.type === 'fund' && n.passported ? 'passported_fund' : n.type; counts[k] = (counts[k] || 0) + 1 }
    for (const e of edges) counts[e.type] = (counts[e.type] || 0) + 1;
    const out = { schema: SCHEMA, lastUpdated: this.meta.lastUpdated || new Date().toISOString(), source: this.meta.source || REGISTER, sample: !!this.meta.sample, notes: this.meta.notes || undefined, counts, nodes, edges };
    if (counts.difc_entity) { out.difcSource = DIFC_REGISTER; out.difcUpdated = this.meta.difcUpdated || null }
    return out;
  };

  function validate(g) {
    const errs = [];
    if (!g || typeof g !== 'object') return ['not an object'];
    if (!Array.isArray(g.nodes)) errs.push('nodes must be an array');
    if (!Array.isArray(g.edges)) errs.push('edges must be an array');
    if (errs.length) return errs;
    const ids = new Set(); const TYPES = ['firm', 'individual', 'fund', 'prohibited', 'notice', 'difc_entity', 'difc_person'];
    const ETYPES = ['HOLDS_ROLE_AT', 'MANAGES_FUND', 'HAS_SUB_FUND', 'APPOINTED_AGENT', 'SHARED_ADDRESS', 'RELATED_ENTITY', 'DIFC_ROLE', 'SAME_ENTITY', 'SAME_PERSON'];
    g.nodes.forEach((n, i) => { if (!n.id) errs.push(`node ${i}: missing id`); else if (ids.has(n.id)) errs.push(`duplicate node id ${n.id}`); else ids.add(n.id); if (!TYPES.includes(n.type)) errs.push(`node ${n.id}: unknown type ${n.type}`); if (!n.name) errs.push(`node ${n.id}: missing name`) });
    g.edges.forEach((e, i) => { if (!ETYPES.includes(e.type)) errs.push(`edge ${e.id || i}: unknown type ${e.type}`); if (!ids.has(e.source)) errs.push(`edge ${e.id || i}: unknown source ${e.source}`); if (!ids.has(e.target)) errs.push(`edge ${e.id || i}: unknown target ${e.target}`) });
    if (!g.lastUpdated) errs.push('missing lastUpdated');
    return errs.slice(0, 50);
  }

  const api = { SCHEMA, REGISTER, DIFC_REGISTER, DIFC_ROLE_ABBR, normPerson, FUNCTIONS: FUNCTIONS.map(f => ({ name: f[0], abbr: f[1] })), FIRM_TYPES, normalize, validate, parseCSV, canonFunction, fnAbbr, canonFirmType, isoDate, slug, normName, normAddr };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DFSANormalize = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
