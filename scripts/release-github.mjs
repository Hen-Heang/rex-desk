// Signs this fork's build for its own app, which reads latest.json from this repository's desktop-updates release.
// Usage: REX_OWN_RELEASE_KEY_PEM=<key> node scripts/release-github.mjs --files <folder> --tag <release holding the files> --repo <owner/name> --out <folder> [--notes "What changed"]
import path from 'node:path';
import { createPrivateKey } from 'node:crypto';
import { parseArgs } from 'node:util';
import { stageRelease } from './release-desktop.mjs';
import { ownKeys } from '../src/updates.js';

const { values } = parseArgs({ options: Object.fromEntries(['files', 'tag', 'repo', 'out', 'notes'].map(name => [name, { type: 'string' }])) });
for (const name of ['files', 'tag', 'repo', 'out']) if (!values[name]) throw new Error(`Pass --${name}.`);
if (!process.env.REX_OWN_RELEASE_KEY_PEM) throw new Error('Set REX_OWN_RELEASE_KEY_PEM, the fork\'s own release key.');
// Checked against the key the app trusts, so a wrong secret fails here and not on people's computers.
const manifest = stageRelease({ files: values.files, out: values.out, notes: values.notes || '', privateKey: createPrivateKey(process.env.REX_OWN_RELEASE_KEY_PEM), publicKey: ownKeys,
  assetUrl: file => `https://github.com/${values.repo}/releases/download/${values.tag}/${encodeURIComponent(path.basename(file))}` });
console.log(`Signed Rex Desk ${manifest.version} for: ${Object.keys(manifest.platforms).join(', ')}`);
