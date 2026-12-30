#!/usr/bin/env node
// Brings the owner's repo (upstream/master) into this fork's master, checks it, and pushes only when asked.
//   node scripts/sync-upstream.mjs                merge and check, nothing leaves this computer
//   node scripts/sync-upstream.mjs --push         also push master to origin
//   node scripts/sync-upstream.mjs --push --watch also wait for CI on the pushed commit
//   node scripts/sync-upstream.mjs --continue     after fixing conflicts by hand: finish the merge, then check
//   --full runs the whole test suite (npm test) instead of the tests the merge touched; --branch and --from pick other refs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 && args[at + 1] ? args[at + 1] : fallback; };
const branch = option('branch', 'master'), from = option('from', 'upstream/master'), remote = from.split('/')[0];

const git = (...parts) => execFileSync('git', parts, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const tryGit = (...parts) => { try { return git(...parts); } catch { return null; } };
const lines = text => (text || '').split('\n').map(line => line.trim()).filter(Boolean);
const say = text => console.log(text);
const stop = (text, code = 1) => { console.error(`\n✖ ${text}`); process.exit(code); };
const run = (command, parts) => spawnSync(command, parts, { cwd: root, stdio: 'inherit' }).status === 0;
// On Windows npm is a .cmd file, which starts only through a shell.
const onWindows = process.platform === 'win32';
const merging = () => existsSync(path.join(root, git('rev-parse', '--git-dir'), 'MERGE_HEAD'));
const unmerged = () => lines(tryGit('diff', '--name-only', '--diff-filter=U'));

function prepare() {
  if (git('branch', '--show-current') !== branch) stop(`Switch to ${branch} first (git switch ${branch}).`);
  if (flag('continue')) return;
  if (!tryGit('remote', 'get-url', remote)) stop(`No "${remote}" remote. Add the owner's repo first: git remote add ${remote} https://github.com/1l3oth/rex-desk.git`);
  if (merging()) stop('A merge is already in progress. Finish it with --continue, or give up with git merge --abort.');
  if (lines(git('status', '--porcelain', '--untracked-files=no')).length) stop('There are uncommitted changes. Commit or stash them first, so the merge holds only the owner\'s work.');
  // Remembered conflict fixes come back by themselves next time the same conflict appears.
  git('config', 'rerere.enabled', 'true'); git('config', 'rerere.autoupdate', 'true');
  say(`Fetching ${remote} and origin…`);
  git('fetch', remote, '--quiet'); git('fetch', 'origin', '--quiet');
  const tracked = tryGit('rev-parse', '--verify', '--quiet', `origin/${branch}`);
  if (tracked) {
    const [ahead, behind] = git('rev-list', '--left-right', '--count', `${branch}...origin/${branch}`).split(/\s+/).map(Number);
    if (behind && ahead) stop(`${branch} and origin/${branch} have both moved. Bring them together first (git pull --no-rebase origin ${branch}).`);
    if (behind) { say(`Fast-forwarding ${branch} to origin/${branch} (${behind} commit${behind > 1 ? 's' : ''}).`); git('merge', '--ff-only', `origin/${branch}`); }
  }
}

function merge() {
  const count = Number(git('rev-list', '--count', `${branch}..${from}`));
  if (!count) { say(`\n✔ Already in sync: ${branch} has everything in ${from}.`); return null; }
  say(`\n${count} new commit${count > 1 ? 's' : ''} from ${from}:`);
  say(lines(git('log', '--format=%h %ad %s', '--date=short', `${branch}..${from}`)).slice(0, 15).map(line => `  ${line.slice(0, 130)}`).join('\n'));
  if (count > 15) say(`  … and ${count - 15} more`);
  const before = git('rev-parse', 'HEAD');
  const merged = spawnSync('git', ['merge', '--no-edit', from], { cwd: root, encoding: 'utf8' });
  const recorded = lines(`${merged.stdout}\n${merged.stderr}`).filter(line => /^(Resolved|Staged) '/.test(line));
  if (recorded.length) say(`\nGit reused earlier conflict fixes for:\n${recorded.map(line => `  ${line}`).join('\n')}`);
  const left = unmerged();
  if (left.length) {
    say(`\nThese files need your choice (both sides changed the same lines):\n${left.map(file => `  ${file}`).join('\n')}`);
    const again = `node scripts/sync-upstream.mjs --continue${flag('push') ? ' --push' : ''}${flag('watch') ? ' --watch' : ''}`;
    stop(`Fix each <<<<<<< block, keeping your fork's change and the owner's where both are wanted, then run:\n  ${again}\nTo give up instead: git merge --abort`);
  }
  if (merging()) git('commit', '--no-edit', '--quiet');
  return before;
}

function finish() {
  if (!merging()) stop('No merge is in progress to continue.');
  const left = unmerged();
  if (left.length) stop(`Still unresolved:\n${left.map(file => `  ${file}`).join('\n')}`);
  const marked = lines(tryGit('diff', '--cached', '--name-only', '-G', '^(<<<<<<<|>>>>>>>) ', 'HEAD'));
  if (marked.length) stop(`Conflict markers are still in:\n${marked.map(file => `  ${file}`).join('\n')}`);
  git('commit', '--no-edit', '--quiet');
  return git('rev-parse', 'HEAD^1');
}

function check(before) {
  say(`\nMerged as ${git('log', '-1', '--format=%h')}. Checking…`);
  const changed = lines(git('diff', '--name-only', before, 'HEAD'));
  if (changed.some(file => /(^|\/)package(-lock)?\.json$/.test(file))) say('\n! Packages changed. node_modules here is shared: update it in the main checkout, never with npm install in a clone.');
  const touched = changed.filter(file => /^test\/[^/]+\.test\.js$/.test(file));
  // Tests of the fork's own features catch an owner change that breaks them without any conflict.
  const forkOwn = lines(git('diff', '--name-only', from, 'HEAD', '--', 'test')).filter(file => /^test\/[^/]+\.test\.js$/.test(file));
  const always = ['test/map.test.js', 'test/feature-map.test.js', 'test/i18n.test.js'];
  const tests = [...new Set([...always, ...touched, ...forkOwn])].filter(file => existsSync(path.join(root, file)));
  const results = [];
  results.push(['design check', run(process.execPath, ['scripts/design-check.mjs'])]);
  if (flag('full')) results.push(['npm test', spawnSync('npm', ['test'], { cwd: root, stdio: 'inherit', shell: true }).status === 0]);
  else {
    say(`\nRunning ${tests.length} test files (the merge's, the fork's own, map and translations)…`);
    results.push([`${tests.length} test files`, run(process.execPath, ['--import', './test/setup-tmp.js', '--test', '--test-timeout=600000', '--test-force-exit', ...tests])]);
  }
  const pushed = tryGit('rev-parse', '--verify', '--quiet', `origin/${branch}`);
  if (pushed) results.push(['commit review answers', run(process.execPath, ['scripts/review-check.mjs', '--range', `${pushed}..HEAD`])]);
  say('\nResults:');
  for (const [name, ok] of results) say(`  ${ok ? '✔' : '✖'} ${name}`);
  return results.every(([, ok]) => ok);
}

function push() {
  say(`\nPushing ${branch} to origin…`);
  if (!run('git', ['push', 'origin', branch])) stop('The push failed.');
  if (!flag('watch')) return;
  const sha = git('rev-parse', 'HEAD');
  say('Waiting for CI on GitHub…');
  let id = '';
  for (let tries = 0; tries < 20 && !id; tries++) {
    const asked = ['run', 'list', '--branch', branch, '--workflow', 'CI', '--commit', sha, '--limit', '1', '--json', 'databaseId', '--jq', '.[0].databaseId'];
    id = (spawnSync('gh', asked, { cwd: root, encoding: 'utf8', shell: onWindows }).stdout || '').trim();
    if (!id) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6000);
  }
  if (!id) stop('No CI run showed up for this commit. Look in the Actions tab on GitHub.');
  const green = spawnSync('gh', ['run', 'watch', id, '--exit-status', '--interval', '30'], { cwd: root, stdio: 'inherit', shell: onWindows }).status === 0;
  if (!green) stop(`CI failed: gh run view ${id} --log-failed`);
  say(`\n✔ CI is green on ${branch}. Ready for master when you say so: git push origin ${branch}:master`);
}

prepare();
const before = flag('continue') ? finish() : merge();
if (before === null) process.exit(0);
const ok = check(before);
if (!ok) stop(`A check failed. The merge is committed on ${branch} but not pushed. Fix it in a new commit, or undo the merge with: git reset --hard ${before.slice(0, 9)}`);
if (flag('push')) push();
else say(`\n✔ ${branch} is merged and checked here. Push it when ready: node scripts/sync-upstream.mjs --push --watch (or git push origin ${branch})`);
