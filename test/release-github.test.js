import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { stageOwnRelease } from '../scripts/release-github.mjs';
import { verifyInstaller } from '../src/updates.js';

test('the fork\'s own release names Windows and Mac in one latest.json, linked to the GitHub release and signed', () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'rex-own-release-')), files = path.join(folder, 'dist'), out = path.join(folder, 'out');
  mkdirSync(files, { recursive: true });
  const names = ['Rex.Desk_0.2.0_x64-setup.exe', 'Rex.Desk_0.2.0_x64_en-US.msi', 'Rex.Desk_0.2.0_x64-portable.zip', 'Rex.Desk_0.2.0_aarch64.app.tar.gz', 'Rex.Desk_0.2.0_aarch64.dmg'];
  for (const name of names) writeFileSync(path.join(files, name), `bytes of ${name}`);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const latest = stageOwnRelease({ files, out, notes: 'What changed', privateKey, publicKey, assetUrl: file => `https://github.com/me/rex-desk/releases/download/desktop-v0.2.0-build1/${path.basename(file)}` });
  assert.equal(latest.version, '0.2.0');
  assert.deepEqual(Object.keys(latest.platforms).sort(), ['darwin-arm64', 'win32-x64']);
  assert.equal(latest.platforms['win32-x64'].url, 'https://github.com/me/rex-desk/releases/download/desktop-v0.2.0-build1/Rex.Desk_0.2.0_x64-setup.exe');
  verifyInstaller(Buffer.from('bytes of Rex.Desk_0.2.0_x64-setup.exe'), latest.platforms['win32-x64'], publicKey);
  assert.equal(latest.downloads.length, names.length);
  assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'stable', 'latest.json'), 'utf8')), latest);
});
