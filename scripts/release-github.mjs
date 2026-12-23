// Signs this fork's build for its own app, which reads latest.json from this repository's desktop-updates release.
// Usage: REX_OWN_RELEASE_KEY_PEM=<key> node scripts/release-github.mjs --files <folder> --tag <release holding the files> --repo <owner/name> --out <folder> [--notes "What changed"]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { createPrivateKey } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { forOlderApps, stageRelease, systemsIn } from './release-desktop.mjs';
import { ownKeys } from '../src/updates.js';

// Each system is staged on its own, as upstream does; the fork's app reads one latest.json naming every system built.
export function stageOwnRelease({ files, out, notes = '', privateKey, publicKey = ownKeys, assetUrl }) {
  const staged = Object.fromEntries(systemsIn(files).map(system => [system, stageRelease({ files, out, system, notes, privateKey, publicKey, assetUrl })]));
  const latest = forOlderApps(staged);
  if (!latest) throw new Error(`No installers in ${files}.`);
  writeFileSync(path.join(out, 'stable', 'latest.json'), JSON.stringify(latest, null, 2));
  return latest;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { values } = parseArgs({ options: Object.fromEntries(['files', 'tag', 'repo', 'out', 'notes'].map(name => [name, { type: 'string' }])) });
  for (const name of ['files', 'tag', 'repo', 'out']) if (!values[name]) throw new Error(`Pass --${name}.`);
  if (!process.env.REX_OWN_RELEASE_KEY_PEM) throw new Error('Set REX_OWN_RELEASE_KEY_PEM, the fork\'s own release key.');
  // Checked against the key the app trusts, so a wrong secret fails here and not on people's computers.
  const manifest = stageOwnRelease({ files: values.files, out: values.out, notes: values.notes || '', privateKey: createPrivateKey(process.env.REX_OWN_RELEASE_KEY_PEM),
    assetUrl: file => `https://github.com/${values.repo}/releases/download/${values.tag}/${encodeURIComponent(path.basename(file))}` });
  console.log(`Signed Rex Desk ${manifest.version} for: ${Object.keys(manifest.platforms).join(', ')}`);
}
