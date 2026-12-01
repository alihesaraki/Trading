import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { bundles } from './manifest.mjs';
import { esmGraphToIife, esmToFragment } from './esm.mjs';

/*
 * Browser entry files stay classic scripts (file:// friendly, shared globals).
 * Sources are small ordered fragments concatenated per scripts/manifest.mjs.
 * Join strategy per bundle is intentional and preserves the original output:
 *   app / styles  -> joined with ''     (fragments are not wrapped)
 *   indicators    -> joined with '\n'
 *   drawings      -> one real ES-module graph, bundled into one strict IIFE
 */
const root = new URL('../', import.meta.url);
const read = (dir, file) => readFile(new URL(dir + file, root), 'utf8');
/* Read each manifest fragment in order; only listed ESM entries are transformed, while classic fragments stay byte-for-byte text. */
const assemble = async ({ dir, files, esm = [] }) =>
    Promise.all(files.map((file) => (esm.includes(file) ? esmToFragment(fileURLToPath(new URL(dir + file, root)), esm.map((f) => fileURLToPath(new URL(dir + f, root)))) : read(dir, file))));

await mkdir(new URL('dist/', root), { recursive: true });

const write = (bundle, text) => writeFile(new URL(bundle.out, root), text);

await write(bundles.app, (await assemble(bundles.app)).join(''));
await write(bundles.indicators, (await assemble(bundles.indicators)).join('\n'));
await write(bundles.styles, (await assemble(bundles.styles)).join(''));
/* drawings: a real module graph (explicit imports/exports), one strict IIFE, no globals published. */
await write(bundles.drawings, '"use strict";\n' + esmGraphToIife(bundles.drawings.files.map((f) => fileURLToPath(new URL(bundles.drawings.dir + f, root))), fileURLToPath(new URL(bundles.drawings.dir, root))));

await import('./build-min.mjs'); /* the page loads dist/min/*; dist/* stays readable for debugging */
