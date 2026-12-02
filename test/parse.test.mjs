import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFirm, parseIndividual, parsePassportedFund, parseListing } from '../scripts/lib/parse.mjs';
import N from '../scripts/lib/normalize.mjs';
const fx = f => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const B = 'https://www.dfsa.ae';

test('firm profile', () => {
  const r = parseFirm(fx('firm.html'), B + '/public-register/firms/example-capital');
  assert.equal(r.ref, 'F009999');
  assert.equal(r.name, 'Example Capital (DIFC) Limited');
  assert.equal(r.legalStatus, 'DIFC Company');
  assert.equal(r.licensedOn, '05-Jul-2021');
  assert.deepEqual(r.endorsements, ['Professional Clients', 'Market Counterparties']);
  assert.deepEqual(r.activities, ['Advising on Financial Products', 'Arranging Deals in Investments']);
  assert.equal(r.individuals.length, 2);
  assert.equal(r.individuals[1].ref, 'I011111');
  assert.equal(r.individuals[1].to, '31-Mar-2023');
  assert.match(r.individuals[0].url, /individuals\/mr-example-one$/);
  assert.equal(r.notices[0].kind, 'Waiver Notice');
});

test('individual profile pairs function blocks with firms', () => {
  const r = parseIndividual(fx('individual.html'), B + '/public-register/individuals/mr-example-one');
  assert.equal(r.ref, 'I020240');
  assert.equal(r.roles.length, 2);
  assert.deepEqual(r.roles[0].functions, ['Licensed Director', 'Senior Executive Officer']);
  assert.equal(r.roles[1].firmRef, 'F008888');
  assert.deepEqual(r.roles[1].functions, ['Finance Officer']);
});

test('passported fund', () => {
  const r = parsePassportedFund(fx('passported.html'), B + '/public-register/passport-funds/16225');
  assert.equal(r.name, 'Example Income Fund 2024');
  assert.equal(r.parentRef, 'C000999');
  assert.equal(r.ref, 'C000999A');
  assert.equal(r.appointedAgent, 'Example Bank PJSC');
  assert.equal(r.sourceId, '16225');
});

test('listing discovery', () => {
  const r = parseListing(fx('listing.html'), B + '/public-register/funds');
  assert.equal(r.links.length, 2);
  assert.equal(r.total, 3);
  assert.equal(r.pages.length, 1);
  assert.equal(r.entries[1]['fund type'], 'Sub Fund');
});

test('normalize end-to-end: roles, managers, agents, derived edges', () => {
  const firm = parseFirm(fx('firm.html'), B + '/public-register/firms/example-capital');
  const ind = parseIndividual(fx('individual.html'), B + '/public-register/individuals/mr-example-one');
  const pf = parsePassportedFund(fx('passported.html'), B + '/public-register/passport-funds/16225');
  const g = N.normalize({ firms: [firm], individuals: [ind], passportedFunds: [pf] }, { lastUpdated: '2026-01-01' });
  assert.deepEqual(N.validate(g), []);
  const role = g.edges.find(e => e.type === 'HOLDS_ROLE_AT' && e.source === 'I020240' && e.target === 'F009999');
  assert.ok(role.functions.includes('Senior Executive Officer'));
  assert.ok(g.edges.some(e => e.type === 'MANAGES_FUND' && e.source === 'F009999' && e.target === 'C000999A'));
  assert.ok(g.edges.some(e => e.type === 'APPOINTED_AGENT' && e.target === 'C000999A'));
  assert.ok(g.edges.some(e => e.type === 'HAS_SUB_FUND' && e.source === 'C000999' && e.target === 'C000999A'));
  assert.ok(g.edges.some(e => e.type === 'RELATED_ENTITY' && e.basis === 'shared officers'));
});

test('CSV import', () => {
  const csv = readFileSync(new URL('../public/data/examples/register-export-example.csv', import.meta.url), 'utf8');
  const g = N.normalize(csv, { lastUpdated: '2026-01-01' });
  assert.deepEqual(N.validate(g), []);
  assert.ok(g.edges.some(e => e.type === 'SHARED_ADDRESS'));
  assert.ok(g.edges.some(e => e.type === 'MANAGES_FUND'));
  assert.equal(g.edges.filter(e => e.type === 'HOLDS_ROLE_AT').length, 3);
});

/* ---- live register markup (tab panes, .table-row/.col), captured from dfsa.ae in Dec 2026 ---- */
import { parseFund, parseProhibited } from '../scripts/lib/parse.mjs';

test('live firm page: details, activities, individuals, regulatory tab only (no menu links)', () => {
  const r = parseFirm(fx('live-firm.html'), B + '/public-register/firms/example-capital');
  assert.equal(r.ref, 'F009999');
  assert.equal(r.name, 'Example Capital (DIFC) Limited');
  assert.equal(r.legalStatus, 'DIFC Company');
  assert.equal(r.licensedOn, '05-Jul-2021');
  assert.deepEqual(r.endorsements, ['Professional Clients']);
  assert.deepEqual(r.activities, ['Arranging Credit & Advising on Credit', 'Advising on Financial Products']);
  assert.equal(r.individuals.length, 2);
  assert.equal(r.individuals[1].to, '31-Mar-2023');
  assert.equal(r.notices.length, 1, 'menu links like "Enforcement" must not become notices');
  assert.equal(r.notices[0].kind, 'Waiver Notice');
  assert.match(r.notices[0].url, /waiver-example\.pdf$/);
});

test('live individual page: functions matched to firms by name, not by order', () => {
  const r = parseIndividual(fx('live-individual.html'), B + '/public-register/individuals/ms-example-officer');
  assert.equal(r.ref, 'I009667');
  assert.equal(r.name, 'Ms Example Officer');
  const beta = r.roles.find(x => x.firmRef === 'F002222'), gamma = r.roles.find(x => x.firmRef === 'F003333'), alpha = r.roles.find(x => x.firmRef === 'F001111');
  assert.deepEqual(beta.functions, ['Senior Manager', 'Compliance Officer', 'Money Laundering Reporting Officer']);
  assert.deepEqual(gamma.functions, ['Finance Officer']);
  assert.equal(gamma.to, '22-Feb-2024');
  assert.deepEqual(alpha.functions, []);
  assert.equal(alpha.to, '01-Mar-2019');
});

test('live fund + sub-fund pages', () => {
  const u = parseFund(fx('live-fund.html'), B + '/public-register/funds/example-open-ended-pcc');
  assert.equal(u.ref, 'C000999'); assert.equal(u.category, 'Exempt Fund');
  assert.equal(u.managerRef, 'F009999'); assert.equal(u.managerName, 'Example Capital (DIFC) Limited');
  assert.deepEqual(u.subFunds.map(x => x.ref), ['C000999A', 'C000999B']);
  const s = parseFund(fx('live-subfund.html'), B + '/public-register/funds/sub_funds/example-income-fund');
  assert.equal(s.ref, 'C000999A'); assert.equal(s.fundType, 'Sub Fund'); assert.equal(s.parentRef, 'C000999');
  const g = N.normalize({ funds: [u, s] }, { lastUpdated: '2026-01-01' });
  assert.equal(g.nodes.find(n => n.id === 'C000999A').category, 'Exempt Fund');
  assert.ok(g.edges.some(e => e.type === 'MANAGES_FUND' && e.source === 'F009999' && e.target === 'C000999'));
});

test('live prohibited grid', () => {
  const rows = parseProhibited(fx('live-prohibited.html'), B + '/public-register/prohibited-individuals');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'Mr Example Restricted'); assert.equal(rows[0].date, '17-09-2020');
  assert.match(rows[0].status, /ongoing/i); assert.match(rows[0].url, /Decision_Notice\.pdf$/);
  assert.equal(rows[1].pendingReview, true); assert.match(rows[1].status, /past/i);
  const g = N.normalize({ prohibited: rows }, { lastUpdated: '2026-01-01' });
  assert.equal(g.nodes.find(n => n.name === 'Mr Example Restricted').date, '2020-09-17');
});

test('live listing rows carry firm type', () => {
  const r = parseListing(fx('live-firms-listing.html'), B + '/public-register/firms');
  assert.equal(r.total, 1274); assert.equal(r.links.length, 2);
  assert.deepEqual(r.rows.map(x => x.cols[2]), ['DNFBP', 'Authorised Firms']);
});

/* ---- Excel export ---- */
import { buildWorkbook } from '../scripts/export-excel.mjs';
test('Excel workbook from the sample dataset', async () => {
  const g = JSON.parse(readFileSync(new URL('../public/data/dfsa-sample.json', import.meta.url), 'utf8'));
  const wb = buildWorkbook(g);
  const names = wb.worksheets.map(w => w.name);
  for (const s of ['About', 'Firms', 'Individuals', 'Roles', 'Funds', 'Prohibited-Restricted', 'Notices', 'Bridges', 'Shared officers (derived)', 'Shared address (derived)']) assert.ok(names.includes(s), s);
  assert.equal(wb.getWorksheet('Firms').rowCount - 1, g.nodes.filter(n => n.type === 'firm').length);
  assert.equal(wb.getWorksheet('Roles').rowCount - 1, g.edges.filter(e => e.type === 'HOLDS_ROLE_AT').length);
  const buf = await wb.xlsx.writeBuffer(); assert.ok(buf.byteLength > 5000);
});
test('prohibited: an empty last page never yields header rows as people', () => {
  const html = '<html><body><div class="table-row"><div class="col">Date of restriction / prohibition</div><div class="col">Name</div><div class="col">Status of restriction / prohibition (ongoing / past)</div></div></body></html>';
  assert.equal(parseProhibited(html, B + '/public-register/prohibited-individuals?page=5').length, 0);
});
