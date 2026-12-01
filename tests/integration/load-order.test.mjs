/*
 * Integration test — load-order contract of scripts/manifest.mjs
 *
 * Why: the app is classic scripts sharing one global scope, so file ORDER is a runtime contract. Reordering a file
 * (or adding one in the wrong place) used to fail only in a browser with "Cannot access X before initialization".
 * Expected behaviour: in every JS bundle (a) no name is declared by two fragments, and (b) no code that runs while a
 * fragment loads reads a `let` / `const` / `class` that is declared in a later fragment or on a later line.
 * The scanner's own behaviour is pinned by fixtures, and a mutation test proves a wrong order IS reported.
 * Dependencies: file system only (read-only), scripts/manifest.mjs, tests/helpers/script-scan.mjs.
 * Limits: static and conservative (see script-scan.mjs); tests/e2e/smoke.e2e.py boots the real bundles in a browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundles } from '../../scripts/manifest.mjs';
import { findLoadOrderHazards, scanFragment } from '../helpers/script-scan.mjs';

const root = new URL('../../', import.meta.url);
const readBundleFragments = (bundle, files = bundle.files) =>
  files.map((file) => ({ name: file, source: readFileSync(new URL(bundle.dir + file, root), 'utf8') }));

for (const [bundleName, bundle] of Object.entries(bundles)) {
  if (bundleName === 'styles') continue;

  test(`${bundleName}: manifest order never reads a let/const/class before it is declared, and nothing is declared twice`, () => {
    const { duplicates, earlyReads } = findLoadOrderHazards(readBundleFragments(bundle));
    assert.deepEqual(duplicates, [], `Declared by more than one fragment:\n${duplicates.join('\n')}`);
    assert.deepEqual(earlyReads, [], `Load-order hazards:\n${earlyReads.join('\n')}`);
  });
}

test('scanner: finds top-level declarations of every kind, including multi-declarators and destructuring', () => {
  const { declarations } = scanFragment('const a = 1, b = [2, 3];\nlet [c, d] = pair();\nvar e;\nfunction f() { const hidden = 1; }\nclass G {}\n');
  assert.deepEqual(declarations.map((entry) => `${entry.kind}:${entry.name}`).sort(), ['class:G', 'const:a', 'const:b', 'function:f', 'let:c', 'let:d', 'var:e']);
});

test('scanner: function and arrow bodies are deferred, call arguments and object literals run at load time', () => {
  const { loadTimeReads } = scanFragment([
    'function later() { return deferredInFunction; }',
    'const arrow = () => deferredInArrow;',
    'addEventListener("x", (event) => { deferredInHandler(event); });',
    'const config = { value: loadedInLiteral, other: 2 };',
    'setup(loadedInCall);',
  ].join('\n'));
  const names = new Set(loadTimeReads.map((read) => read.name));
  for (const expected of ['loadedInLiteral', 'loadedInCall']) assert.ok(names.has(expected), `${expected} must be a load-time read`);
  for (const ignored of ['deferredInFunction', 'deferredInArrow', 'deferredInHandler', 'event']) assert.ok(!names.has(ignored), `${ignored} must be deferred`);
});

test('scanner: strings, template text, comments and regex literals never count as code', () => {
  const { loadTimeReads, declarations } = scanFragment([
    '// const inComment = 1;',
    'const text = "const inString = 2; mention";',
    'const template = `value ${realRead} and const inTemplate`;',
    'const pattern = /const inRegex = [{(]/g;',
    '/* let inBlock = 3; */',
  ].join('\n'));
  assert.deepEqual(declarations.map((entry) => entry.name).sort(), ['pattern', 'template', 'text']);
  assert.deepEqual([...new Set(loadTimeReads.map((read) => read.name))], ['realRead']);
});

test('hazards: reading a const at load time before a later fragment declares it is reported', () => {
  const report = findLoadOrderHazards([
    { name: 'first.js', source: 'const early = lateValue + 1;\n' },
    { name: 'second.js', source: 'const lateValue = 2;\n' },
  ]);
  assert.equal(report.earlyReads.length, 1);
  assert.match(report.earlyReads[0], /first\.js reads "lateValue".*second\.js/);
});

test('hazards: reading a name only inside a function body is fine, whatever the order', () => {
  const report = findLoadOrderHazards([
    { name: 'first.js', source: 'function useLater() { return lateValue; }\nconst cb = () => lateValue;\n' },
    { name: 'second.js', source: 'const lateValue = 2;\n' },
  ]);
  assert.deepEqual(report, { duplicates: [], earlyReads: [] });
});

test('hazards: a name declared by two fragments is reported', () => {
  const report = findLoadOrderHazards([
    { name: 'first.js', source: 'const shared = 1;\n' },
    { name: 'second.js', source: 'var shared = 2;\n' },
  ]);
  assert.equal(report.duplicates.length, 1);
});

test('mutation: moving the shared-state fragment in front of bootstrap in the real app bundle is detected', () => {
  const files = [...bundles.app.files];
  const stateIndex = files.indexOf('core/state.js');
  files.splice(stateIndex, 1);
  files.unshift('core/state.js');
  const { earlyReads } = findLoadOrderHazards(readBundleFragments(bundles.app, files));
  assert.ok(earlyReads.some((line) => line.startsWith('core/state.js')), 'a wrong order must be reported, got: ' + earlyReads.join(' | '));
});
