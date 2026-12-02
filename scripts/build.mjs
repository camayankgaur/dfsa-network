// Copies public/ → docs/ for GitHub Pages (Settings › Pages › Deploy from branch › main /docs).
// All paths in the app are relative, so the site works at https://<user>.github.io/<repo>/.
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import N from './lib/normalize.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'public'), dst = join(root, process.argv[2] || 'docs');
for (const f of ['data/dfsa-sample.json', 'data/dfsa-graph.json']) {
  const p = join(src, f); if (!existsSync(p)) continue;
  const errs = N.validate(JSON.parse(readFileSync(p, 'utf8')));
  if (errs.length) { console.error(`${f} is invalid:`, errs); process.exit(1) }
}
rmSync(dst, { recursive: true, force: true }); mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true, filter: s => !/\.previous\.json$/.test(s) });
writeFileSync(join(dst, '.nojekyll'), '');
const hasGraph = existsSync(join(src, 'data/dfsa-graph.json'));
writeFileSync(join(dst, 'data/manifest.json'), JSON.stringify({ graph: hasGraph, sample: true, builtAt: new Date().toISOString(), lastUpdated: hasGraph ? JSON.parse(readFileSync(join(src, 'data/dfsa-graph.json'), 'utf8')).lastUpdated : null }) + '\n');
const stamp = existsSync(join(src, 'data/dfsa-graph.json')) ? JSON.parse(readFileSync(join(src, 'data/dfsa-graph.json'), 'utf8')).lastUpdated : 'sample only';
console.log(`Built ${dst} (dataset: ${stamp})`);
