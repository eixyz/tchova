// Lists texts used with tr() that have no Portuguese yet, and unused ones.
//   npm run test:i18n
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const files = readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f) && !/i18n\.ts$|pt\.ts$/.test(f)).map((f) => join('src', f));
const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
const un = (s) => s.replace(/\\(.)/g, '$1');
const used = new Set([...all.matchAll(/\btr\(\s*'((?:\\.|[^'\\])*)'/g)].map((m) => un(m[1])));
for (const m of all.matchAll(/\btr\([^()]*\? '((?:\\.|[^'\\])*)' : '((?:\\.|[^'\\])*)'/g)) { used.add(un(m[1])); used.add(un(m[2])); }
// Texts kept in tables and passed to tr() later.
const table = (file, re) => { for (const m of readFileSync(file, 'utf8').matchAll(re)) used.add(un(m[1])); };
table('src/games/logic.ts', /(?:title|players|blurb): '((?:\\.|[^'\\])*)'/g);
table('src/games/HowToPlay.tsx', /(?:goal: |tip: |steps: \[|^\s+|', )'((?:\\.|[^'\\])+)'/gm);
table('src/components/SafetyDialogs.tsx', /label: '([^']+)'/g);
const { PT } = await import('../src/lib/pt.ts');
const missing = [...used].filter((k) => !(k in PT)).sort();
const holes = Object.entries(PT).filter(([k, v]) => String(k.match(/\{\d\}/g)?.sort() ?? '') !== String(v.match(/\{\d\}/g)?.sort() ?? '')).map(([k]) => k);
missing.forEach((k) => console.log(JSON.stringify(k)));
holes.forEach((k) => console.log('placeholders differ:', k));
console.log(`${used.size} texts, ${missing.length} without Portuguese, ${holes.length} with wrong placeholders`);
process.exit(missing.length || holes.length ? 1 : 0);
