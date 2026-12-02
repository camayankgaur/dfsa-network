// Copies public/ → docs/ for GitHub Pages (Settings › Pages › Deploy from branch › main /docs),
// merges DIFC records from data/difc/ into the published graph, and writes the Excel workbooks.
// All paths in the app are relative, so the site works at https://<user>.github.io/<repo>/.
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import N from './lib/normalize.mjs';
import { writeWorkbook, combinedGraph, readDifcRecords } from './export-excel.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'public'), dst = resolve(root, process.argv[2] || 'docs'), difcDir = join(root, 'data/difc');
for (const f of ['data/dfsa-sample.json', 'data/dfsa-graph.json']) {
  const p = join(src, f); if (!existsSync(p)) continue;
  const errs = N.validate(JSON.parse(readFileSync(p, 'utf8')));
  if (errs.length) { console.error(`${f} is invalid:`, errs); process.exit(1) }
}
rmSync(dst, { recursive: true, force: true }); mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true, filter: s => !/\.previous\.json$/.test(s) });
writeFileSync(join(dst, '.nojekyll'), '');

const hasGraph = existsSync(join(src, 'data/dfsa-graph.json'));
const difc = readDifcRecords(difcDir);
// Published graph = DFSA scrape + DIFC records, re-normalised so parser/normaliser fixes apply
// without waiting for the next scrape. Before the first scrape the workbooks use the sample.
let g;
if (hasGraph) {
  g = combinedGraph(join(src, 'data/dfsa-graph.json'), difcDir);
  const errs = N.validate(g); if (errs.length) { console.error('combined graph is invalid:', errs); process.exit(1) }
  writeFileSync(join(dst, 'data/dfsa-graph.json'), JSON.stringify(g) + '\n');
} else g = N.normalize(JSON.parse(readFileSync(join(src, 'data/dfsa-sample.json'), 'utf8')));
const workbooks = { dfsa: 'data/dfsa-register.xlsx', difc: 'data/difc-register.xlsx', both: 'data/dfsa-difc-register.xlsx' };
for (const [register, f] of Object.entries(workbooks)) await writeWorkbook(g, join(dst, f), { register });

writeFileSync(join(dst, 'data/manifest.json'), JSON.stringify({
  graph: hasGraph, sample: true, xlsx: workbooks.dfsa, workbooks, xlsxSample: !hasGraph, builtAt: new Date().toISOString(),
  lastUpdated: hasGraph ? g.lastUpdated : null,
  difc: { entities: g.counts.difc_entity || 0, people: g.counts.difc_person || 0, updated: g.difcUpdated || null, files: difc.files.length },
}) + '\n');
console.log(`Built ${dst} (DFSA: ${hasGraph ? g.lastUpdated : 'sample only'}; DIFC: ${g.counts.difc_entity || 0} entities from ${difc.files.length} file(s); workbooks: ${Object.keys(workbooks).join(', ')})`);
