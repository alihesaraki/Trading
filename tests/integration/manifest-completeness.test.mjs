/*
 * Integration test — scripts/manifest.mjs completeness
 *
 * Why: scripts/build.mjs concatenates ONLY the files listed in the manifest, so a new source file that is not
 * listed is silently never shipped ("code that never runs"), and a listed file that was renamed breaks the build.
 * Expected behaviour: every src/**\/*.js and src/**\/styles/*.css file is listed exactly once, in the bundle that
 * matches its type/folder (indicators/ -> indicators, drawings/ -> drawings, other .js -> app, .css -> styles); every listed file exists.
 * Dependencies: file system only (read-only). Unit test files (*.test.mjs) are intentionally not bundle sources.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { bundles } from '../../scripts/manifest.mjs';

const root = new URL('../../', import.meta.url);
const listFiles = (extension) => {
  const found = [];
  const walk = (relative) => {
    for (const entry of readdirSync(new URL('src/' + relative, root), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${relative}${entry.name}/`);
      else if (entry.name.endsWith(extension)) found.push(relative + entry.name);
    }
  };
  walk('');
  return found.sort();
};
const belongsTo = (name, file) => {
  if (name === 'styles') return true;
  const feature = file.split('/')[0];
  return name === 'app' ? feature !== 'indicators' && feature !== 'drawings' : feature === name;
};

for (const [name, bundle] of Object.entries(bundles)) {
  const extension = name === 'styles' ? '.css' : '.js';

  test(`${name}: every source file is listed in the manifest, once`, () => {
    const onDisk = listFiles(extension).filter((file) => belongsTo(name, file));
    const unlisted = onDisk.filter((file) => !bundle.files.includes(file));
    assert.deepEqual(unlisted, [], `Not in scripts/manifest.mjs (would never be bundled): ${unlisted.join(', ')}`);
    const duplicates = bundle.files.filter((file, index) => bundle.files.indexOf(file) !== index);
    assert.deepEqual(duplicates, [], `Listed more than once: ${duplicates.join(', ')}`);
  });

  test(`${name}: every manifest entry exists on disk`, () => {
    const missing = bundle.files.filter((file) => !existsSync(new URL(bundle.dir + file, root)));
    assert.deepEqual(missing, [], `Listed but missing: ${missing.join(', ')}`);
  });
}
