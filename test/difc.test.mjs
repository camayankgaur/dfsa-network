import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import N, { DIFC } from '../scripts/lib/normalize.mjs';
import { buildWorkbook } from '../scripts/export-excel.mjs';
const fx = f => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const sample = () => JSON.parse(readFileSync(new URL('../public/data/dfsa-sample.json', import.meta.url), 'utf8'));

test('DIFC company page text → record with current and former officers', () => {
  const [r] = DIFC.toRecords(fx('difc-detail.txt'));
  assert.equal(r.regNo, '99102'); assert.equal(r.name, 'Saffron Dune Asset Management Ltd');
  assert.equal(r.status, 'Active'); assert.equal(r.category, 'Financial-related');
  assert.equal(r.licenseType, 'Regulated'); assert.equal(r.legalStructure, 'Private Company');
  assert.equal(r.registeredOn, '2018-09-02'); assert.equal(r.licenseValidity, '2027-09-01');
  assert.deepEqual(r.activities, ['Managing Assets', 'Managing a Collective Investment Fund']);
  assert.match(r.address, /^Office 704, Saffron Court/);
  const by = role => r.officers.filter(o => o.role === role && o.status === 'current').map(o => o.name);
  assert.deepEqual(by('Director'), ['Ms Leila Haddad-Morton', 'Daniel Okafor']);
  assert.deepEqual(by('Shareholder'), ['Saffron Dune Holdings Limited']);
  assert.deepEqual(by('Secretary'), ['Cobalt Reach Corporate Services Ltd']);
  assert.deepEqual(r.officers.filter(o => o.status === 'former'), [{ name: 'Karim Haddad', role: 'Director', status: 'former', to: '2026-03-31' }]);
  assert.deepEqual(r.formerNames, ['Saffron Dune Capital Ltd']);
  assert.equal(r.detail, true);
});

test('DIFC listing cards, page API records and CSV', () => {
  const cards = DIFC.toRecords(fx('difc-cards.txt'));
  assert.deepEqual(cards.map(c => [c.regNo, c.status, c.category]), [['99102', 'Active', 'Financial-related'], ['99150', 'Active', 'Non-financial']]);
  assert.deepEqual(cards[1].activities, ['Holding Company']);
  const api = DIFC.toRecords({ Data: { companyList: [{ Id: 'a0X1', Name: 'Example SPV Ltd', ROC_Status__c: 'Active', Registration_License_No__c: '9001', Legal_Type_of_Entity__c: 'Special Purpose Company', ROC_reg_incorp_Date__c: '2022-01-05', License_Activity_Details__c: 'Special Purpose Vehicle;' }] } });
  assert.equal(api[0].regNo, '9001'); assert.equal(api[0].legalStructure, 'Special Purpose Company'); assert.match(api[0].url, /companyId=a0X1$/);
  const csv = DIFC.toRecords('registered_number,name,status,directors,shareholders,former_directors,dfsa_ref\n9002,Example Holdings Limited,Active,"Ann Lee; Bo Chan",Example Group Ltd,Cy Diaz until 01.02.2024,F900101\n');
  assert.equal(csv[0].officers.length, 4); assert.equal(csv[0].dfsaRef, 'F900101');
  assert.equal(csv[0].officers.find(o => o.name === 'Cy Diaz').to, '2024-02-01');
  // a full page beats a listing card for the same registered number
  const merged = DIFC.mergeAll([...cards, ...DIFC.toRecords(fx('difc-detail.txt'))]);
  assert.equal(merged.length, 2); assert.equal(merged.find(m => m.regNo === '99102').officers.length, 5);
  // CSV round trip
  const back = DIFC.toRecords(DIFC.toCSV(merged));
  assert.equal(back.find(m => m.regNo === '99102').officers.length, 5);
});

test('combined graph: DIFC nodes, same-entity and likely-same-person links', () => {
  const g = N.normalize(sample(), { difc: DIFC.toRecords(fx('difc-detail.txt')), replaceDifc: true });
  assert.deepEqual(N.validate(g), []);
  const n = id => g.nodes.find(x => x.id === id);
  assert.equal(n('D99102').register, 'DIFC'); assert.equal(n('F900102').register, 'DFSA');
  const same = g.edges.filter(e => e.type === 'SAME_ENTITY' && e.source === 'D99102');
  assert.deepEqual(same.map(e => e.target), ['F900102']);
  // directors who are also Authorised Individuals of the matched firm
  const sp = g.edges.filter(e => e.type === 'SAME_PERSON' && /^DP-/.test(e.source) && ['I900201', 'I900202'].includes(e.target));
  assert.equal(sp.length, 2);
  // a former director with a similar name at another firm is NOT matched
  assert.ok(!g.edges.some(e => e.type === 'SAME_PERSON' && e.target === 'I900208'));
  // a DFSA firm named as DIFC company secretary links to the DFSA node itself
  assert.ok(g.edges.some(e => e.type === 'DIFC_ROLE' && e.source === 'F900108' && e.target === 'D99102' && e.roles.includes('Secretary')));
  // rebuild keeps manual links and recomputes derived ones
  const again = N.normalize(g);
  assert.equal(again.edges.filter(e => e.type === 'SAME_ENTITY').length, g.edges.filter(e => e.type === 'SAME_ENTITY').length);
});

test('ambiguous names are not linked across registers', () => {
  const g = N.normalize({ firms: [{ ref: 'F900001', name: 'Twin Capital Ltd' }, { ref: 'F900002', name: 'Twin Capital Limited' }], difcEntities: [{ regNo: '1', name: 'Twin Capital (DIFC) Ltd' }] }, { lastUpdated: '2026-01-01' });
  assert.equal(g.edges.filter(e => e.type === 'SAME_ENTITY').length, 0);
});

test('Excel: DFSA, DIFC and combined workbooks', async () => {
  const g = sample();
  const names = r => buildWorkbook(g, { register: r }).worksheets.map(w => w.name);
  assert.ok(!names('dfsa').some(s => /DIFC/.test(s)));
  assert.deepEqual(names('difc'), ['About', 'DIFC Entities', 'DIFC Officers', 'DIFC Bridges', 'DIFC Shared (derived)']);
  const both = names('both');
  for (const s of ['Firms', 'Roles', 'DIFC Entities', 'DIFC Officers', 'DFSA-DIFC Links']) assert.ok(both.includes(s), s);
  const wb = buildWorkbook(g, { register: 'difc' });
  assert.equal(wb.getWorksheet('DIFC Entities').rowCount - 1, g.nodes.filter(n => n.type === 'difc_entity').length);
  assert.equal(wb.getWorksheet('DIFC Officers').rowCount - 1, g.edges.filter(e => e.type === 'DIFC_ROLE').length);
  assert.ok(buildWorkbook(g, { register: 'both' }).getWorksheet('DFSA-DIFC Links').rowCount > 4);
  assert.throws(() => buildWorkbook(g, { register: 'adgm' }));
});
