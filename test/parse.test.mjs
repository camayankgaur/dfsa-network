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
