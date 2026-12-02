// Builds public/data/dfsa-sample.json from fictitious raw records.
// Every firm, person, fund and notice here is INVENTED for demonstration. Reference
// numbers use ranges (F9…, I9…, C9…) that are not issued on the DFSA register.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import N, { DIFC } from './lib/normalize.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const A = {
  lattice: 'Level 12, Lattice Tower, DIFC, PO Box 900100, Dubai, UAE',
  saffron: 'Office 704, Saffron Court, DIFC, PO Box 900200, Dubai, UAE',
  cobalt: 'Unit 3, Level 2, Cobalt House, DIFC, PO Box 900800, Dubai, UAE',
};
const firms = [
  { ref: 'F900101', name: 'Falconridge Capital (DIFC) Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '14-Mar-2016', address: A.lattice, endorsements: ['Professional Clients'], activities: ['Managing a Collective Investment Fund', 'Advising on Financial Products', 'Arranging Deals in Investments'] },
  { ref: 'F900102', name: 'Saffron Dune Asset Management Ltd', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '02-Sep-2018', address: A.saffron, endorsements: ['Professional Clients', 'Retail Clients'], activities: ['Managing a Collective Investment Fund', 'Managing Assets', 'Providing Custody'] },
  { ref: 'F900103', name: 'Saffron Dune Advisory Ltd', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '19-Jan-2020', address: A.saffron, endorsements: ['Professional Clients'], activities: ['Advising on Financial Products', 'Arranging Credit or Advising on Credit'] },
  { ref: 'F900104', name: 'Meridian Lattice Partners Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '07-Jun-2015', address: 'Level 5, Meridian Arc, DIFC, PO Box 900400, Dubai, UAE', endorsements: ['Professional Clients', 'Market Counterparties'], activities: ['Dealing in Investments as Agent', 'Dealing in Investments as Principal', 'Arranging Custody'] },
  { ref: 'F900105', name: 'Qamar Harbour Bank (DIFC Branch)', legalStatus: 'Non-DIFC Company', firmType: 'Authorised Firm', licensedOn: '23-Nov-2011', address: 'Level 30, Harbour Spire, DIFC, PO Box 900500, Dubai, UAE', endorsements: ['Professional Clients', 'Market Counterparties'], activities: ['Accepting Deposits', 'Providing Credit', 'Dealing in Investments as Principal'] },
  { ref: 'F900106', name: 'Northgate Trustee Services Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '11-Apr-2019', address: 'Office 210, Northgate Pavilion, DIFC, PO Box 900600, Dubai, UAE', endorsements: ['Professional Clients'], activities: ['Providing Trust Services', 'Acting as the Trustee of a Fund'] },
  { ref: 'F900107', name: 'Oasis Ledger Auditors LLP', legalStatus: 'Non-DIFC Limited Liability Partnership', firmType: 'Registered Auditor', licensedOn: '30-Oct-2013', address: 'Level 9, Ledger Point, Sheikh Zayed Road, PO Box 900700, Dubai, UAE', activities: ['Audit Services', 'Domestic Funds', 'Domestic Authorised Firms'] },
  { ref: 'F900108', name: 'Cobalt Reach Corporate Services Ltd', legalStatus: 'DIFC Company', firmType: 'DNFBP', licensedOn: '15-Feb-2021', address: A.cobalt, activities: ['Company Service Provider'] },
  { ref: 'F900109', name: 'Halcyon Exchange Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Market Institution', licensedOn: '01-Jul-2014', address: 'Level 1, Halcyon Plaza, DIFC, PO Box 900900, Dubai, UAE', activities: ['Operating an Exchange'] },
  { ref: 'F900110', name: 'Tamarind Wealth (DIFC) Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '18-Aug-2017', address: A.cobalt, endorsements: ['Professional Clients', 'Retail Clients'], activities: ['Managing a Collective Investment Fund', 'Advising on Financial Products', 'Managing Assets'],
    notices: [
      { kind: 'Waiver Notice', title: 'Waiver: fund custody arrangements (sample)', date: '12-Feb-2025' },
      { kind: 'Modification Notice', title: 'Modification: capital reporting frequency (sample)', date: '03-Jun-2024' },
    ] },
  { ref: 'F900111', name: 'Juniper Crest Capital Ltd', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '09-Mar-2014', status: 'Withdrawn', address: 'Office 1102, Juniper Heights, DIFC, PO Box 901100, Dubai, UAE', activities: ['Arranging Deals in Investments'],
    notices: [{ kind: 'Regulatory Action', title: 'Decision Notice: Juniper Crest Capital (sample)', date: '21-Sep-2022' }] },
  { ref: 'F900112', name: 'Azure Meadow Fund Services Limited', legalStatus: 'DIFC Company', firmType: 'Authorised Firm', licensedOn: '26-May-2022', address: A.cobalt, endorsements: ['Professional Clients'], activities: ['Providing Fund Administration'] },
];
// [ref, name, [[firmRef, functions, from, to?], ...]]
const people = [
  ['I900201', 'Ms Leila Haddad-Morton', [['F900101', 'Licensed Director', '14-Mar-2016'], ['F900102', 'Licensed Director', '02-Sep-2018'], ['F900103', 'Licensed Director', '19-Jan-2020']]],
  ['I900202', 'Mr Daniel Okafor', [['F900102', 'Senior Executive Officer,Licensed Director', '02-Sep-2018'], ['F900103', 'Licensed Director', '19-Jan-2020']]],
  ['I900203', 'Mr Rohan Mehta', [['F900102', 'Finance Officer,Senior Manager', '10-Jan-2023'], ['F900101', 'Finance Officer', '01-May-2019', '31-Dec-2022']]],
  ['I900204', 'Ms Sara Lindqvist', [['F900102', 'Compliance Officer,Money Laundering Reporting Officer', '02-Sep-2018'], ['F900103', 'Compliance Officer,Money Laundering Reporting Officer', '19-Jan-2020']]],
  ['I900205', 'Mr Omar Al Nuaimi', [['F900101', 'Senior Executive Officer', '14-Mar-2016']]],
  ['I900206', 'Ms Priya Raman', [['F900101', 'Finance Officer,Senior Manager', '15-Jan-2023']]],
  ['I900207', 'Mr Tomasz Nowak', [['F900101', 'Compliance Officer,Money Laundering Reporting Officer', '01-Jun-2021'], ['F900104', 'Compliance Officer', '07-Jun-2015', '30-May-2021']]],
  ['I900208', 'Mr Karim Haddad', [['F900104', 'Senior Executive Officer,Licensed Director', '07-Jun-2015'], ['F900111', 'Licensed Director', '09-Mar-2014', '15-Apr-2017']]],
  ['I900209', 'Ms Hannah Brooks', [['F900104', 'Finance Officer', '12-Oct-2020']]],
  ['I900210', 'Mr Yusuf Rahimi', [['F900104', 'Money Laundering Reporting Officer', '01-Jun-2021'], ['F900110', 'Money Laundering Reporting Officer', '18-Aug-2017']]],
  ['I900211', 'Mr Ahmed Saeed Bin Hamad', [['F900105', 'Senior Executive Officer', '23-Nov-2011']]],
  ['I900212', 'Ms Claire Dubois', [['F900105', 'Finance Officer', '04-Mar-2019']]],
  ['I900213', 'Mr Vikram Iyer', [['F900105', 'Compliance Officer,Money Laundering Reporting Officer', '17-Jul-2018']]],
  ['I900214', 'Mr Julian Ashford', [['F900105', 'Licensed Director', '23-Nov-2011'], ['F900106', 'Licensed Director', '11-Apr-2019'], ['F900109', 'Licensed Director', '01-Jul-2014']]],
  ['I900215', 'Ms Fatima Al Zarooni', [['F900106', 'Senior Executive Officer', '11-Apr-2019'], ['F900112', 'Licensed Director', '26-May-2022']]],
  ['I900216', 'Mr George Petrou', [['F900106', 'Compliance Officer,Money Laundering Reporting Officer', '11-Apr-2019'], ['F900112', 'Compliance Officer', '26-May-2022']]],
  ['I900217', 'Ms Nadia Karam', [['F900107', 'Audit Principal', '30-Oct-2013']]],
  ['I900218', 'Mr Ben Carter', [['F900107', 'Audit Principal', '05-Feb-2020']]],
  ['I900219', 'Mr Sameer Kapoor', [['F900108', 'Senior Executive Officer,Money Laundering Reporting Officer', '15-Feb-2021']]],
  ['I900220', 'Ms Elena Rossi', [['F900109', 'Senior Executive Officer', '01-Jul-2014']]],
  ['I900221', 'Mr Imran Siddiqui', [['F900109', 'Compliance Officer,Money Laundering Reporting Officer', '20-Sep-2016'], ['F900110', 'Compliance Officer', '18-Aug-2017', '01-Feb-2023']]],
  ['I900222', 'Ms Mariam Al Ali', [['F900110', 'Senior Executive Officer', '18-Aug-2017']]],
  ['I900223', 'Mr Lucas Meyer', [['F900110', 'Finance Officer', '02-Mar-2023'], ['F900112', 'Finance Officer', '26-May-2022']]],
  ['I900224', 'Mr Hassan Qureshi', [['F900110', 'Licensed Director', '18-Aug-2017'], ['F900111', 'Licensed Director', '09-Mar-2014', '21-Sep-2022']]],
  ['I900225', 'Mr Restricted Sample Person', [['F900111', 'Senior Executive Officer', '09-Mar-2014', '21-Sep-2022']]],
  ['I900226', 'Ms Aisha Mansour', [['F900112', 'Senior Executive Officer', '26-May-2022']]],
  ['I900227', 'Mr Peter Lang', [['F900103', 'Senior Executive Officer', '19-Jan-2020']]],
  ['I900228', 'Ms Ingrid Holm', [['F900101', 'Licensed Director', '14-Mar-2016', '30-Jun-2020'], ['F900104', 'Licensed Director', '01-Jul-2020']]],
];
const individuals = people.map(([ref, name, roles]) => ({
  ref, name, roles: roles.map(([firmRef, functions, from, to]) => ({ firmRef, functions: functions.split(','), from, to: to || '', status: to ? 'Authorised Individuals (Withdrawn)' : 'Authorised Individuals' })),
}));
const funds = [
  { ref: 'C900301', name: 'Falconridge Real Assets Fund (CEIC) Limited', fundType: 'Registered Fund', category: 'Exempt Fund', managerRef: 'F900101', registeredOn: '20-Oct-2017' },
  { ref: 'C900302', name: 'Saffron Dune Umbrella Fund PCC', fundType: 'Registered Fund', category: 'Public Fund', managerRef: 'F900102', registeredOn: '15-Jan-2019' },
  { ref: 'C900302A', name: 'Saffron Dune Sukuk Income Cell', fundType: 'Sub Fund', category: 'Public Fund', managerRef: 'F900102', parentRef: 'C900302', registeredOn: '15-Jan-2019' },
  { ref: 'C900302B', name: 'Saffron Dune GCC Equity Cell', fundType: 'Sub Fund', category: 'Public Fund', managerRef: 'F900102', parentRef: 'C900302', registeredOn: '02-Mar-2020' },
  { ref: 'C900302C', name: 'Saffron Dune Infrastructure Cell', fundType: 'Sub Fund', category: 'Public Fund', managerRef: 'F900102', parentRef: 'C900302', registeredOn: '11-Nov-2023' },
  { ref: 'C900303', name: 'Saffron Dune Private Credit Fund', fundType: 'Registered Fund', category: 'Qualified Investor Fund', managerRef: 'F900102', registeredOn: '08-Aug-2022' },
  { ref: 'C900304', name: 'Tamarind Global Allocation Fund', fundType: 'Registered Fund', category: 'Exempt Fund', managerRef: 'F900110', registeredOn: '30-Jan-2019' },
  { ref: 'C900305', name: 'Pelican Point Feeder Fund', fundType: 'Registered Fund', category: 'Exempt Fund', managerName: 'Pelican Point Investments Ltd', registeredOn: '14-Apr-2021' },
];
const passportedFunds = [
  { ref: 'C900302A', sourceId: '900001', name: 'Saffron Dune Sukuk Income Cell', parentRef: 'C900302', managerName: 'Saffron Dune Asset Management Ltd', managerRegulator: 'DFSA', appointedAgent: 'Gulf Example Bank PJSC', publicPrivate: 'Public', passportedTo: ['SCA'], status: 'Passported Fund (Active)', registeredOn: '2021-02-24' },
  { sourceId: '900002', name: 'Meridian Lattice ADGM Opportunities Fund', domicile: 'ADGM', domestic: false, managerName: 'Meridian Lattice Partners Limited', managerRegulator: 'DFSA', appointedAgent: 'Qamar Harbour Bank (DIFC Branch)', publicPrivate: 'Private', passportedTo: ['DFSA'], status: 'Passported Fund (Active)', registeredOn: '2023-05-09' },
  { sourceId: '900003', name: 'Northgate Sukuk Fund', domicile: 'ADGM', domestic: false, managerName: 'Northgate Capital (ADGM) Ltd', managerRegulator: 'FSRA', appointedAgent: 'Qamar Harbour Bank (DIFC Branch)', publicPrivate: 'Private', passportedTo: ['DFSA', 'SCA'], status: 'Passported Fund (Active)', registeredOn: '2024-10-01' },
];
const prohibited = [
  { name: 'Mr Restricted Sample Person', status: 'Prohibited', restriction: 'Prohibited from performing any function in connection with financial services in or from the DIFC', decisionRef: 'DN-SAMPLE-2022-07', date: '21-Sep-2022', individualRef: 'I900225', firms: [{ ref: 'F900111' }] },
  { name: 'Ms Prohibited Sample Two', status: 'Restricted', restriction: 'Restricted from performing Licensed Functions', decisionRef: 'DN-SAMPLE-2024-02', date: '05-Mar-2024', pendingReview: true, firms: [{ ref: 'F900111' }] },
];

// Fictitious DIFC Public Register entities (registered numbers 99xxx are not issued). Some are the
// DIFC registration of a sample DFSA firm (linked by name); others are holding companies and
// SPVs that only appear on the DIFC register and connect through shared directors / shareholders.
const D = (regNo, name, extra) => ({ regNo, name, status: 'Active', source: 'sample', ...extra });
const dir = (...names) => names.map(n => ({ name: n, role: 'Director', status: 'current' }));
const difcEntities = [
  D('99101', 'Falconridge Capital (DIFC) Limited', { category: 'Financial-related', licenseType: 'Regulated', legalStructure: 'Private Company', registeredOn: '2016-02-01', address: A.lattice.replace('DIFC', 'Dubai International Financial Centre'), activities: ['Managing a Collective Investment Fund'], detail: true,
    officers: [...dir('Ms Leila Haddad-Morton', 'Mr Omar Al Nuaimi'), { name: 'Falconridge Holdings Limited', role: 'Shareholder', status: 'current' }, { name: 'Ms Ingrid Holm', role: 'Director', status: 'former', to: '2020-06-30' }] }),
  D('99102', 'Saffron Dune Asset Management Ltd', { tradingName: 'Saffron Dune', category: 'Financial-related', licenseType: 'Regulated', legalStructure: 'Private Company', registeredOn: '2018-08-20', address: A.saffron, activities: ['Managing Assets', 'Managing a Collective Investment Fund'], detail: true,
    officers: [...dir('Ms Leila Haddad-Morton', 'Daniel Okafor'), { name: 'Saffron Dune Holdings Limited', role: 'Shareholder', status: 'current' }, { name: 'Cobalt Reach Corporate Services Ltd', role: 'Secretary', status: 'current' }] }),
  D('99150', 'Saffron Dune Holdings Limited', { category: 'Non-financial', licenseType: 'Non Regulated', legalStructure: 'Private Company', registeredOn: '2018-05-10', address: A.saffron, activities: ['Holding Company'], detail: true,
    officers: [...dir('Daniel Okafor', 'Mr Faisal Rahman'), { name: 'Saffron Dune Group Ltd (Cayman)', role: 'Shareholder', status: 'current' }] }),
  D('99151', 'Saffron Dune Real Estate SPV Limited', { category: 'Non-financial', licenseType: 'Non Regulated', legalStructure: 'Special Purpose Company', registeredOn: '2021-03-15', address: A.cobalt, activities: ['Special Purpose Vehicle'], detail: true,
    officers: [...dir('Mr Faisal Rahman', 'Ms Leila Haddad-Morton'), { name: 'Saffron Dune Holdings Limited', role: 'Shareholder', status: 'current' }, { name: 'Cobalt Reach Corporate Services Ltd', role: 'Secretary', status: 'current' }] }),
  D('99152', 'Lattice Infrastructure Holdings Ltd', { category: 'Non-financial', licenseType: 'Non Regulated', legalStructure: 'Private Company', registeredOn: '2022-11-01', address: 'Unit 14, Level 3, Gate Annex, Dubai International Financial Centre, Dubai, United Arab Emirates', activities: ['Holding Company'], detail: true,
    officers: [...dir('Mr Omar Al Nuaimi', 'Mr Faisal Rahman'), { name: 'Falconridge Holdings Limited', role: 'Shareholder', status: 'current' }] }),
  D('99153', 'Falconridge Holdings Limited', { category: 'Non-financial', licenseType: 'Non Regulated', legalStructure: 'Private Company', registeredOn: '2015-12-01', address: A.lattice.replace('DIFC', 'Dubai International Financial Centre'), activities: ['Holding Company'], detail: true,
    officers: dir('Mr Omar Al Nuaimi', 'Ms Priya Raman') }),
  D('99160', 'Qamar Harbour Bank', { tradingName: 'Qamar Harbour Bank (DIFC Branch)', category: 'Financial-related', licenseType: 'Regulated', legalStructure: 'Recognised Company', incorporatedIn: 'Bahrain', registeredOn: '2011-10-01', address: 'Level 30, Harbour Spire, Dubai International Financial Centre, Dubai, United Arab Emirates', activities: ['Accepting Deposits', 'Providing Credit'], detail: true,
    officers: [...dir('Mr Julian Ashford'), { name: 'Qamar Harbour Bank B.S.C.', role: 'Shareholder', status: 'current' }] }),
  D('99170', 'Juniper Crest Capital Ltd', { status: 'Dissolved', category: 'Financial-related', licenseType: 'Regulated', legalStructure: 'Private Company', registeredOn: '2014-02-01', dissolvedOn: '2023-01-31', activities: ['Arranging Deals in Investments'], detail: true,
    officers: [{ name: 'Mr Karim Haddad', role: 'Director', status: 'former', to: '2017-04-15' }, { name: 'Mr Hassan Qureshi', role: 'Director', status: 'former', to: '2022-09-21' }] }),
  D('99180', 'Gate Annex Cafe LLC', { category: 'Retail', licenseType: 'Non Regulated', legalStructure: 'Limited Liability Company', registeredOn: '2023-06-01', address: 'Unit 14, Level 3, Gate Annex, Dubai International Financial Centre, Dubai, United Arab Emirates', activities: ['Restaurant'], officers: dir('Ms Rania Saleh') }),
];

const graph = N.normalize({ firms, individuals, funds, passportedFunds, prohibited, difcEntities }, {
  difcUpdated: '2026-12-02',
  sample: true, lastUpdated: '2026-12-02T00:00:00Z',
  notes: 'SAMPLE DATA — every entity is fictitious and for demonstration only. Run the GitHub Action to load the public DFSA register; add DIFC records under data/difc/.',
});
const errs = N.validate(graph);
if (errs.length) { console.error(errs); process.exit(1) }
mkdirSync(join(root, 'public/data/examples'), { recursive: true });
writeFileSync(join(root, 'public/data/dfsa-sample.json'), JSON.stringify(graph, null, 1) + '\n');
writeFileSync(join(root, 'public/data/examples/raw-records-example.json'), JSON.stringify({ sample: true, notes: 'Fictitious raw records in the scraper output format', firms: firms.slice(0, 3), individuals: individuals.slice(0, 5), funds: funds.slice(0, 2) }, null, 1) + '\n');
writeFileSync(join(root, 'public/data/examples/register-export-example.csv'),
`type,ref,name,firm_ref,firm_name,functions,status,effective_date,withdrawal_date,address,firm_type,fund_manager,fund_category
firm,F900801,Example Harbour Advisers Ltd,,,,,,,"Level 3, Example House, DIFC, Dubai",Authorised Firm,,
firm,F900802,Example Ridge Capital Ltd,,,,,,,"Level 3, Example House, DIFC, Dubai",Authorised Firm,,
individual,I900801,Ms Example Director,F900801,,Licensed Director,Authorised Individuals,01-Jan-2023,,,,,
individual,I900801,Ms Example Director,F900802,,Licensed Director;Senior Executive Officer,Authorised Individuals,01-Feb-2024,,,,,
individual,I900802,Mr Example Officer,F900802,,Compliance Officer;Money Laundering Reporting Officer,Authorised Individuals (Withdrawn),01-Feb-2024,30-Jun-2025,,,,
fund,C900801,Example Ridge Income Fund,,,,,,,,,Example Ridge Capital Ltd,Exempt Fund
`);
writeFileSync(join(root, 'public/data/examples/difc-records-example.csv'), DIFC.toCSV(DIFC.toRecords(difcEntities.slice(0, 4).map((r, i) => ({ ...r, regNo: String(99801 + i) })))));
console.log('sample:', graph.counts);
