// Builds the preview page's scripts into plugin/mdzip-preview/, beside the
// plugin: preview.js (MDZip's reading view) and mermaid.min.js (loaded only
// for documents with a diagram). Run `npm ci && npm run build` here after
// changing @mdzip/editor's version, and commit the output. Matches
// mdzip-win-prev/web/build.mjs, apart from where the output goes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', 'plugin', 'mdzip-preview');
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(here, 'preview.mjs')],
  outfile: path.join(out, 'preview.js'),
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  // The mermaid extension's own import('mermaid') is never used: the page
  // passes loadMermaid, which loads mermaid.min.js on demand. The math
  // extension's import is the same, with loadMath and math.min.js.
  external: ['mermaid', './math-library.js'],
  logLevel: 'warning',
});

// KaTeX with its styles and fonts, for documents with a formula.
await build({
  entryPoints: [path.join(here, 'node_modules', '@mdzip', 'editor', 'dist', 'math-library.js')],
  outfile: path.join(out, 'math.min.js'),
  bundle: true,
  format: 'iife',
  globalName: 'mdzipMath',
  target: 'es2020',
  minify: true,
  legalComments: 'inline',
  logLevel: 'warning',
});

fs.copyFileSync(
  path.join(here, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
  path.join(out, 'mermaid.min.js'),
);

const editor = JSON.parse(fs.readFileSync(path.join(here, 'node_modules', '@mdzip', 'editor', 'package.json'), 'utf8'));
const mermaid = JSON.parse(fs.readFileSync(path.join(here, 'node_modules', 'mermaid', 'package.json'), 'utf8'));
fs.writeFileSync(path.join(out, 'versions.txt'), `@mdzip/editor ${editor.version}\nmermaid ${mermaid.version}\n`);
for (const file of ['preview.js', 'mermaid.min.js', 'math.min.js']) {
  console.log(`${file}: ${(fs.statSync(path.join(out, file)).size / 1024).toFixed(0)} KB`);
}
