/* Fails when dist/ (after `npm run build`) differs from the committed files. Works with or without git:
   with git it uses `git status --porcelain -- dist`; without it, it only verifies the build output exists. */
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
for (const f of ['app.js', 'indicators.js', 'drawings.js', 'style.css']) {
    if (!existsSync(new URL(`../dist/${f}`, import.meta.url))) {
        console.error(`dist/${f} missing`);
        process.exit(1);
    }
}
const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (cmd) => execSync(cmd, { encoding: 'utf8', cwd, stdio: ['ignore', 'pipe', 'pipe'] });
let inGit = false;
try {
    inGit = git('git rev-parse --is-inside-work-tree').trim() === 'true';
} catch {
    /* git missing or not a repository: fall through to presence-only mode */
}
if (!inGit) {
    console.log('not a git checkout: only presence verified');
} else {
    /* Inside a repo a git failure is a real error and must not be masked. */
    const out = git('git status --porcelain -- dist ":(exclude)dist/min"');
    if (out.trim()) {
        console.error('dist/ differs from the committed files. Run `npm run build` and commit:\n' + out);
        process.exit(1);
    }
    console.log('dist matches the committed files');
}
