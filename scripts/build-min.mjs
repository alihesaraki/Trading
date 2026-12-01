/* Optional: minified copies of dist/* in dist/min/. Needs esbuild (not a runtime dependency). Classic scripts: top-level names are NOT mangled. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
/* Resolve paths from the project root so the script works from any cwd. */
const root = fileURLToPath(new URL('../', import.meta.url));
let esbuild;
try {
    esbuild = await import('esbuild');
} catch {
    console.error('esbuild not installed: npm i -D esbuild');
    process.exit(1);
}
await mkdir(root + 'dist/min', { recursive: true });
/* Keep the minified outputs in the same fixed bundle order as loader.js; source maps/readable dist files remain untouched. */
for (const [f, loader] of [
    ['app.js', 'js'],
    ['indicators.js', 'js'],
    ['drawings.js', 'js'],
    ['style.css', 'css'],
]) {
    const src = await readFile(root + 'dist/' + f, 'utf8');
    const { code } = await esbuild.transform(src, { loader, minify: true, legalComments: 'none' });
    await writeFile(root + 'dist/min/' + f, code);
    console.log(f, src.length, '->', code.length);
}
