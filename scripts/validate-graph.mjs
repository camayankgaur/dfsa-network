// Usage: node scripts/validate-graph.mjs [file]   (defaults to the live dataset, else the sample)
import { readFileSync, existsSync } from 'node:fs';
import N from './lib/normalize.mjs';
const f = process.argv[2] || (existsSync('public/data/dfsa-graph.json') ? 'public/data/dfsa-graph.json' : 'public/data/dfsa-sample.json');
const g = JSON.parse(readFileSync(f, 'utf8'));
const errs = N.validate(g);
if (errs.length) { console.error(`${f}: ${errs.length} problem(s)\n` + errs.join('\n')); process.exit(1) }
console.log(`${f}: OK — ${g.nodes.length} nodes, ${g.edges.length} edges, updated ${g.lastUpdated}${g.sample ? ' (sample)' : ''}`);
