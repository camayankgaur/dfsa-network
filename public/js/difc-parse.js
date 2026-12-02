/* DIFC Public Register → records.
   Turns what a person sees on https://www.difc.com/business/public-register into plain
   records the graph normaliser understands (kind: 'difc_entity').
   Accepts: a company detail page's text (Ctrl+A, Ctrl+C), listing cards' text, the JSON the
   register page itself loads while you browse, a capture-tool export, or CSV.
   No network access: this file never fetches anything.                                     */
(function (root) {
  'use strict';
  const SOURCE = 'https://www.difc.com/business/public-register';
  const str = v => (v == null ? '' : String(v)).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const uniq = a => [...new Set(a.filter(Boolean))];

  // 26.08.2021 / 26/08/2021 / 2021-08-26 → 2021-08-26
  function isoDate(v) {
    const s = str(v); if (!s) return '';
    let m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return s;
  }
  const canonCategory = c => str(c).replace(/\s*-\s*/g, '-').replace(/^non-financial$/i, 'Non-financial').replace(/^financial-related$/i, 'Financial-related');

  /* ---- officer roles ---- */
  const ROLE_RE = /director|secretar|shareholder|member|partner|manager|founder|council|guardian|trustee|signator|representative|beneficial|\bubo\b|liquidator|administrator|controller|chair/i;
  function canonRole(label) {
    const s = str(label).toLowerCase().replace(/^(current|former|name of( the)?|names of( the)?|list of)\s+/g, '').replace(/[:()]/g, ' ').trim();
    if (/general partner/.test(s)) return 'General Partner';
    if (/limited partner/.test(s)) return 'Limited Partner';
    if (/shareholder/.test(s)) return 'Shareholder';
    if (/secretar/.test(s)) return 'Secretary';
    if (/director/.test(s)) return 'Director';
    if (/founding member|founder/.test(s)) return 'Founder';
    if (/council/.test(s)) return 'Council Member';
    if (/guardian/.test(s)) return 'Guardian';
    if (/trustee/.test(s)) return 'Trustee';
    if (/signator/.test(s)) return 'Authorised Signatory';
    if (/representative/.test(s)) return 'Authorised Representative';
    if (/beneficial|\bubo\b/.test(s)) return 'Beneficial Owner';
    if (/liquidator/.test(s)) return 'Liquidator';
    if (/manager/.test(s)) return 'Manager';
    if (/partner/.test(s)) return 'Partner';
    if (/member/.test(s)) return 'Member';
    return s.replace(/s$/, '').replace(/\b\w/g, c => c.toUpperCase());
  }
  function officerLine(line, role, status) {
    let name = str(line), to = '', from = '';
    let m = name.match(/\s+until\s+(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4}|\d{4}-\d{2}-\d{2})\s*$/i); if (m) { to = isoDate(m[1]); name = name.slice(0, m.index).trim(); status = 'former' }
    m = name.match(/\s+(?:from|since)\s+(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4})\s*$/i); if (m) { from = isoDate(m[1]); name = name.slice(0, m.index).trim() }
    name = name.replace(/[,;]+$/, '').trim();
    if (!name || /^(none|n\/?a|not applicable|-)$/i.test(name)) return null;
    return { name, role, status, ...(to ? { to } : {}), ...(from ? { from } : {}) };
  }

  /* ---- a company detail page (its visible text) ---- */
  const SECTIONS = { 'entity overview': 'overview', 'entity details': 'details', 'data protection': 'dp', 'former properties': 'former', 'difc location': 'end' };
  function parseDetailText(text, url) {
    const lines = String(text || '').split(/\r?\n/).map(str).filter(Boolean);
    const ri = lines.findIndex(l => /^Registered\s*#\s*\d+/i.test(l));
    if (ri < 0) return null;
    const regNo = lines[ri].match(/#\s*(\d+)/)[1];
    const r = { kind: 'difc_entity', regNo, name: '', status: '', category: '', activities: [], officers: [], formerNames: [], formerAddresses: [], dataProtection: {}, detail: true, url: str(url), source: SOURCE };
    // header block: Registered #N, name, status, category … up to "Entity Overview"
    const head = []; let i = ri + 1;
    for (; i < lines.length && !SECTIONS[lines[i].toLowerCase()]; i++) head.push(lines[i]);
    r.name = head[0] || lines[ri - 1] || '';
    if (head[1]) r.status = head[1];
    if (head[2]) r.category = canonCategory(head[2]);
    let sec = 'overview', label = null;
    const single = (k, v) => {
      const lk = k.toLowerCase();
      if (sec === 'dp') { r.dataProtection[k] = v; if (/data protection officer appointed/.test(lk)) r.dpoAppointed = v; return }
      if (sec === 'former') { if (/registered office/.test(lk)) r.formerAddresses.push(v); else if (/name/.test(lk)) r.formerNames.push(v); else if (ROLE_RE.test(k)) { const o = officerLine(v, canonRole(k), 'former'); if (o) r.officers.push(o) } return }
      if (lk === 'current name') r.name = v;
      else if (lk === 'current registered office' || lk === 'registered office' || lk === 'location') r.address = v;
      else if (/^trading name/.test(lk)) r.tradingName = r.tradingName ? r.tradingName + '; ' + v : v;
      else if (/^type of licen[cs]e/.test(lk)) r.licenseType = v;
      else if (/^legal structure|^legal type/.test(lk)) r.legalStructure = v;
      else if (/^date of registration|^date of incorporation/.test(lk)) r.registeredOn = isoDate(v);
      else if (/^date of (dissolution|de-?registration|strike|cessation)/.test(lk)) r.dissolvedOn = isoDate(v);
      else if (/^licen[cs]e validity|^licen[cs]e expiry/.test(lk)) r.licenseValidity = isoDate(v);
      else if (/^dnfbp/.test(lk)) r.dnfbp = v;
      else if (/^financial year end/.test(lk)) r.financialYearEnd = v;
      else if (/incorporated|country of (origin|incorporation)/.test(lk)) r.incorporatedIn = v;
      else if (/^activities$/.test(lk)) r.activities.push(...v.split(';').map(str));
      else if (ROLE_RE.test(k) && !/data protection/.test(lk)) { const o = officerLine(v, canonRole(k), /former/.test(lk) ? 'former' : 'current'); if (o) r.officers.push(o) }
      else (r.other = r.other || {})[k] = v;
    };
    for (; i < lines.length; i++) {
      const l = lines[i], low = l.toLowerCase();
      if (SECTIONS[low]) { sec = SECTIONS[low]; label = null; if (sec === 'end') break; continue }
      if (/^(get direction|dine at|shop in|find art in)$/i.test(l)) break;
      const m = l.match(/^([^:]{2,120}?)\s*:\s*(.*)$/);
      if (m && !/^https?$/i.test(m[1])) {
        const k = m[1].trim(), v = m[2].trim();
        if (v) { label = null; single(k, v) } else label = k;
        continue;
      }
      if (!label) continue;
      const lk = label.toLowerCase();
      if (/^activities$/.test(lk)) r.activities.push(...l.split(';').map(str));
      else if (/registered office/.test(lk)) { if (sec === 'former') r.formerAddresses.push(l); else r.address = r.address ? r.address + ', ' + l : l }
      else if (/^trading name/.test(lk)) r.tradingName = r.tradingName ? r.tradingName + '; ' + l : l;
      else if (/^current name|^former name|^previous name/.test(lk)) { if (sec === 'former' || /former|previous/.test(lk)) r.formerNames.push(l); else r.name = l }
      else if (sec === 'dp') r.dataProtection[label] = r.dataProtection[label] ? r.dataProtection[label] + '; ' + l : l;
      else if (ROLE_RE.test(label)) { const o = officerLine(l, canonRole(label), sec === 'former' || /former/.test(lk) ? 'former' : 'current'); if (o) r.officers.push(o) }
      else if (sec !== 'former') (r.other = r.other || {})[label] = ((r.other || {})[label] ? r.other[label] + '; ' : '') + l;
    }
    r.activities = uniq(r.activities);
    return tidy(r);
  }

  /* ---- listing cards (search results) ---- */
  function parseCardText(text, url) {
    const lines = String(text || '').split(/\r?\n/).map(str).filter(Boolean);
    const ri = lines.findIndex(l => /^Registered\s*#\s*\d+/i.test(l)); if (ri < 0) return null;
    const r = { kind: 'difc_entity', regNo: lines[ri].match(/#\s*(\d+)/)[1], name: lines[ri + 1] || '', status: lines[ri + 2] || '', activities: [], url: str(url), source: SOURCE };
    for (const l of lines.slice(ri + 3)) {
      const m = l.match(/^Location\s*:\s*(.*)$/i);
      if (m) r.address = m[1];
      else if (!r.category && /financial|retail|non\s*-\s*financial|^(regulated|non regulated)$/i.test(l) && !/;/.test(l)) r.category = canonCategory(l);
      else r.activities.push(...l.split(';').map(str));
    }
    r.activities = uniq(r.activities);
    return tidy(r);
  }
  function parseListingText(text) {
    const parts = String(text || '').split(/(?=^\s*Registered\s*#\s*\d+)/im).filter(p => /Registered\s*#\s*\d+/i.test(p));
    return parts.map(p => parseCardText(p)).filter(Boolean);
  }

  /* ---- JSON the register page loads while browsing ---- */
  function fromApiRecord(o) {
    if (!o || typeof o !== 'object') return null;
    const regNo = str(o.Registration_License_No__c || o.registrationNumber || o.RegistrationNumber);
    const name = str(o.Name || o.name);
    if (!regNo && !name) return null;
    const act = str(o.License_Activity_Details__c || o.activities);
    return tidy({
      kind: 'difc_entity', regNo: regNo.replace(/^#/, ''), name, status: str(o.ROC_Status__c || o.status),
      category: canonCategory(o.Type_for_PR__c || o.Company_Type__c || ''), legalStructure: str(o.Legal_Type_of_Entity__c || o.Legal_Entity_Type__c),
      registeredOn: isoDate(o.ROC_reg_incorp_Date__c), activities: uniq(act.split(';').map(str)), natureOfBusiness: str(o.Nature_of_business__c),
      address: str(o.Registered_Address__c), website: str(o.Website),
      url: o.Id ? `${SOURCE}/public-register-details?companyId=${encodeURIComponent(o.Id)}` : '', source: SOURCE,
    });
  }

  /* ---- CSV (your own exports or hand-made lists) ---- */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c; continue }
      if (c === '"') q = true; else if (c === ',' || c === '\t') { row.push(cell); cell = '' }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row) }
    const ne = rows.filter(r => r.some(x => str(x))); if (ne.length < 2) return [];
    const head = ne[0].map(h => str(h).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
    return ne.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, str(r[i])])));
  }
  const pick = (o, ...ks) => { for (const k of ks) if (o[k] != null && str(o[k])) return str(o[k]); return '' };
  const list = v => str(v) ? str(v).split(/\s*[;|]\s*/).filter(Boolean) : [];
  const isDifcRow = r => !!pick(r, 'registered_number', 'difc_registered_number', 'registered_no', 'reg_no', 'registration_number', 'difc_reg_no', 'registered') || /difc/i.test(pick(r, 'kind', 'type', 'register', 'record_type'));
  function fromCSVRow(r) {
    const officers = [];
    const add = (names, role, status) => list(names).forEach(n => { const o = officerLine(n, role, status); if (o) officers.push(o) });
    for (const [k, v] of Object.entries(r)) {
      if (!v) continue;
      if (/(^|_)officers$/.test(k)) {
        for (const x of list(v)) {
          const m = x.match(/^(.*?)\s*\(([^)]+)\)\s*$/); let inner = m ? m[2] : '';
          const until = inner.match(/\s+until\s+(\S+)\s*$/i); if (until) inner = inner.slice(0, until.index);
          const former = /^former|^previous|^past/.test(k) || /former|previous/i.test(inner) || !!until;
          const o = officerLine(m ? m[1] : x, inner ? canonRole(inner.replace(/^(former|previous)\s+/i, '')) : 'Director', former ? 'former' : 'current');
          if (o) { if (until) o.to = isoDate(until[1]); officers.push(o) }
        }
        continue;
      }
      if (!ROLE_RE.test(k.replace(/_/g, ' ')) || /data_protection/.test(k)) continue;
      add(v, canonRole(k.replace(/_/g, ' ')), /^former|^previous|^past/.test(k) ? 'former' : 'current');
    }
    return tidy({
      kind: 'difc_entity', regNo: pick(r, 'registered_number', 'difc_registered_number', 'registered_no', 'reg_no', 'registration_number', 'difc_reg_no', 'registered').replace(/^#/, ''),
      name: pick(r, 'name', 'entity_name', 'company_name', 'current_name'), status: pick(r, 'status', 'entity_status'), category: canonCategory(pick(r, 'category', 'type', 'sector', 'entity_type').replace(/^difc.*$/i, '')),
      licenseType: pick(r, 'type_of_license', 'type_of_licence', 'license_type', 'licence_type'), legalStructure: pick(r, 'legal_structure', 'legal_type'),
      tradingName: pick(r, 'trading_name'), activities: list(pick(r, 'activities', 'business_activities')), address: pick(r, 'address', 'registered_office', 'current_registered_office', 'location'),
      registeredOn: isoDate(pick(r, 'date_of_registration', 'registered_on', 'registration_date')), dissolvedOn: isoDate(pick(r, 'date_of_dissolution', 'dissolved_on')),
      licenseValidity: isoDate(pick(r, 'license_validity', 'licence_validity')), financialYearEnd: pick(r, 'financial_year_end'), incorporatedIn: pick(r, 'country_of_incorporation', 'incorporated_in'),
      officers, url: pick(r, 'url', 'register_url'), dfsaRef: pick(r, 'dfsa_ref', 'dfsa_reference', 'dfsa_firm_ref').toUpperCase(), source: SOURCE,
    });
  }

  function tidy(r) {
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) continue;
      o[k] = typeof v === 'string' ? str(v) : v;
    }
    if (o.regNo) o.regNo = String(o.regNo).replace(/\D/g, '') || o.regNo;
    return o.regNo || o.name ? o : null;
  }

  /* ---- merge: the richer capture wins, gaps are filled from the others ---- */
  function mergeRecord(a, b) {
    if (!a) return b; if (!b) return a;
    const [hi, lo] = b.detail && !a.detail ? [b, a] : [a, b];
    const o = { ...lo, ...hi };
    for (const k of ['activities', 'formerNames', 'formerAddresses']) o[k] = uniq([...(hi[k] || []), ...(lo[k] || [])]);
    if (hi.detail) o.officers = hi.officers || []; else o.officers = (hi.officers && hi.officers.length ? hi.officers : lo.officers) || [];
    for (const k of Object.keys(lo)) if ((o[k] == null || o[k] === '') && lo[k] != null) o[k] = lo[k];
    o.detail = !!(a.detail || b.detail);
    return tidy(o);
  }
  const keyOf = r => r.regNo ? '#' + r.regNo : 'n:' + str(r.name).toLowerCase();
  function mergeAll(records) {
    const m = new Map();
    for (const r of records) { if (!r) continue; const k = keyOf(r); m.set(k, mergeRecord(m.get(k), r)) }
    return [...m.values()];
  }

  /* ---- anything → records ---- */
  function toRecords(input) {
    if (input == null) return [];
    if (typeof input === 'string') {
      const t = input.trim(); if (!t) return [];
      if (/^[\[{]/.test(t)) { try { return toRecords(JSON.parse(t)) } catch (e) { /* fall through: maybe page text */ } }
      if (/Registered\s*#\s*\d+/i.test(t)) {
        if (/Entity Overview|Entity Details/i.test(t)) return mergeAll(t.split(/(?=^\s*Home\s*$)/im).map(x => parseDetailText(x)).filter(Boolean));
        return mergeAll(parseListingText(t));
      }
      const rows = parseCSV(t); return mergeAll(rows.filter(isDifcRow).map(fromCSVRow));
    }
    if (Array.isArray(input)) return mergeAll(input.flatMap(x => {
      if (!x || typeof x !== 'object') return [];
      if (x.Registration_License_No__c != null || x.ROC_Status__c != null) return [fromApiRecord(x)];
      if (x.Data || x.entities || x.difcEntities || x.companyList) return toRecords(x);
      return [tidy({ kind: 'difc_entity', ...x, kind_: undefined })];
    }));
    if (typeof input === 'object') {
      if (input.schema === 'difc-records/1' || Array.isArray(input.entities)) return toRecords(input.entities || []);
      if (Array.isArray(input.difcEntities)) return toRecords(input.difcEntities);
      if (input.Data && Array.isArray(input.Data.companyList)) return toRecords(input.Data.companyList);
      if (Array.isArray(input.companyList)) return toRecords(input.companyList);
      if (input.Registration_License_No__c != null) return [fromApiRecord(input)].filter(Boolean);
      if (input.regNo || input.kind === 'difc_entity') return [tidy({ ...input, kind: 'difc_entity' })].filter(Boolean);
    }
    return [];
  }
  const looksLikeDifc = input => {
    if (typeof input === 'string') return /Registered\s*#\s*\d+/i.test(input) || /"schema"\s*:\s*"difc-records/.test(input) || /Registration_License_No__c/.test(input) || /^[^\n]*\b(registered_number|difc_registered_number|reg_no)\b/i.test(input);
    return !!(input && (input.schema === 'difc-records/1' || input.difcEntities || (input.Data && input.Data.companyList)));
  };
  function exportFile(records) { return { schema: 'difc-records/1', source: SOURCE, capturedAt: new Date().toISOString(), count: records.length, entities: records } }
  const CSV_COLS = ['regNo', 'name', 'status', 'category', 'licenseType', 'legalStructure', 'tradingName', 'registeredOn', 'dissolvedOn', 'licenseValidity', 'financialYearEnd', 'incorporatedIn', 'address', 'activities', 'directors', 'secretaries', 'shareholders', 'other_officers', 'former_officers', 'url'];
  function toCSV(records) {
    const q = v => { const s = Array.isArray(v) ? v.join('; ') : str(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s };
    const of = (r, f) => (r.officers || []).filter(f).map(o => o.name + (o.to ? ' until ' + o.to : ''));
    const head = CSV_COLS.map(c => c === 'regNo' ? 'registered_number' : c.replace(/[A-Z]/g, x => '_' + x.toLowerCase()));
    return [head.join(','), ...records.map(r => CSV_COLS.map(c => q(
      c === 'directors' ? of(r, o => o.status !== 'former' && o.role === 'Director') : c === 'secretaries' ? of(r, o => o.status !== 'former' && o.role === 'Secretary')
        : c === 'shareholders' ? of(r, o => o.status !== 'former' && o.role === 'Shareholder') : c === 'other_officers' ? (r.officers || []).filter(o => o.status !== 'former' && !['Director', 'Secretary', 'Shareholder'].includes(o.role)).map(o => `${o.name} (${o.role})`)
          : c === 'former_officers' ? (r.officers || []).filter(o => o.status === 'former').map(o => `${o.name} (former ${o.role}${o.to ? ' until ' + o.to : ''})`) : r[c])).join(','))].join('\n') + '\n';
  }

  const api = { SOURCE, parseDetailText, parseCardText, parseListingText, fromApiRecord, fromCSVRow, isDifcRow, toRecords, mergeRecord, mergeAll, looksLikeDifc, exportFile, toCSV, canonRole, isoDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DIFCParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
