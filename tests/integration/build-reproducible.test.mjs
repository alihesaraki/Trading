/*
 * Integration test — the committed dist/ equals what the build produces, and every bundle parses.
 *
 * Why: dist/*.js and dist/style.css are generated, committed files that the browser actually loads. CI already
 * rebuilds and diffs them; this test gives the same guarantee locally, in seconds, without touching dist/.
 * Expected behaviour: building into a temporary copy of the project yields byte-identical files; each JS bundle
 * is syntactically valid classic-script code.
 * Dependencies: scripts/build.mjs and scripts/manifest.mjs are run as-is in a temp directory (nothing is mocked,
 * the real dist/ is never written).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { bundles } from '../../scripts/manifest.mjs';

const root = new URL('../../', import.meta.url).pathname;
const scratch = mkdtempSync(join(tmpdir(), 'build-check-'));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

function buildIntoScratch() {
  for (const entry of ['package.json', 'scripts', 'src']) cpSync(join(root, entry), join(scratch, entry), { recursive: true });
  const result = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: scratch, encoding: 'utf8' });
  assert.equal(result.status, 0, `build failed: ${result.stderr}`);
}

test('rebuilding produces byte-identical bundles to the committed dist/', () => {
  buildIntoScratch();
  for (const bundle of Object.values(bundles)) {
    assert.equal(
      readFileSync(join(scratch, bundle.out), 'utf8') === readFileSync(join(root, bundle.out), 'utf8'), true,
      `${bundle.out} is stale: run \`npm run build\` and commit dist/`,
    );
  }
});

test('every JavaScript bundle is syntactically valid', () => {
  for (const [name, bundle] of Object.entries(bundles)) {
    if (name === 'styles') continue;
    assert.doesNotThrow(() => new vm.Script(readFileSync(join(root, bundle.out), 'utf8'), { filename: bundle.out }), bundle.out);
  }
});
