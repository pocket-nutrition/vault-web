// SPDX-License-Identifier: AGPL-3.0-or-later

// Copies the shared stylesheets into public/vendor/ and records where each came from.
//
// This page writes no colour, shadow or font of its own, and no bar or footer: it ships a copy of
//   - the design system   foundations/tokens.css (palette and roles) and foundations/blocks.css (shared blocks)
//   - the website         src/components/site-nav/site-nav.css and site-footer/site-footer.css
//                         (the group bar, site bar and footer every Pocket Nutrition site shares)
// The copies live in public/vendor/ because the Docker build only sees this repository. SOURCES.json records
// each file's source commit and SHA-256; test/vendoredCss.test.js fails when a copy is edited by hand.
//
// Usage, from this repository, with the design and website clones next to it (`../design` and `../website`,
// or `../pocket-nutrition-design` and `../pocket-nutrition-website`), or anywhere else with PN_DESIGN_DIR
// and PN_WEBSITE_DIR:
//   node scripts/sync-design.mjs               refresh the copies from the committed sources
//   node scripts/sync-design.mjs --check       exit 1 when a clone has a newer version
//   node scripts/sync-design.mjs tokens.css    either of them for the named copies only

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR = join(ROOT, 'public', 'vendor');
export const MANIFEST = join(VENDOR, 'SOURCES.json');

/** Where a clone is looked for: the variable first, then the public and the internal folder names. */
const REPOSITORIES = {
  'pocket-nutrition-design': { variable: 'PN_DESIGN_DIR', siblings: ['design', 'pocket-nutrition-design'] },
  'pocket-nutrition-website': { variable: 'PN_WEBSITE_DIR', siblings: ['website', 'pocket-nutrition-website'] },
};

export const FILES = {
  'tokens.css': ['pocket-nutrition-design', 'foundations/tokens.css'],
  'blocks.css': ['pocket-nutrition-design', 'foundations/blocks.css'],
  'site-nav.css': ['pocket-nutrition-website', 'src/components/site-nav/site-nav.css'],
  'site-footer.css': ['pocket-nutrition-website', 'src/components/site-footer/site-footer.css'],
};

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });

/** The clone of a repository, or null when there is none on this machine. */
export function cloneOf(repository) {
  const { variable, siblings } = REPOSITORIES[repository];
  const candidates = process.env[variable] ? [resolve(process.env[variable])] : siblings.map((name) => resolve(ROOT, '..', name));
  return candidates.find((path) => existsSync(join(path, '.git'))) ?? null;
}

/** A file as committed in a clone, or null when the clone does not have that commit. */
export function committedFile(repo, commit, path) {
  try {
    return git(repo, 'show', `${commit}:${path}`);
  } catch {
    return null;
  }
}

/** The file as committed at the clone's HEAD, refusing uncommitted edits. */
function committedSource(repository, path) {
  const repo = cloneOf(repository);
  if (!repo) throw new Error(`no clone of ${repository}: set ${REPOSITORIES[repository].variable}`);
  if (git(repo, 'status', '--porcelain', '--', path).toString().trim()) {
    throw new Error(`${repository}/${path} has uncommitted changes: commit them first`);
  }
  const commit = git(repo, 'log', '-1', '--format=%H', '--', path).toString().trim();
  if (!commit) throw new Error(`${repository} has no committed ${path}`);
  return { data: committedFile(repo, commit, path), commit };
}

function main(check, names) {
  const unknown = names.filter((name) => !FILES[name]);
  if (unknown.length) throw new Error(`not a vendored file: ${unknown.join(', ')} (${Object.keys(FILES).join(', ')})`);
  const chosen = Object.entries(FILES).filter(([name]) => names.length === 0 || names.includes(name));
  // The copies left out keep their entry.
  const manifest = names.length && existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
  const drift = [];
  for (const [name, [repository, path]] of chosen) {
    const { data, commit } = committedSource(repository, path);
    const target = join(VENDOR, name);
    if (check) {
      if (!existsSync(target) || !readFileSync(target).equals(data)) drift.push(`${name} differs from ${repository}@${commit.slice(0, 7)}:${path}`);
      continue;
    }
    mkdirSync(VENDOR, { recursive: true });
    writeFileSync(target, data);
    manifest[name] = { repository, path, commit, sha256: sha256(data) };
  }
  if (check) {
    for (const line of drift) console.log(line);
    return drift.length ? 1 : 0;
  }
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`synced ${chosen.map(([name]) => name).join(', ')} into public/vendor`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    process.exit(main(args.includes('--check'), args.filter((arg) => arg !== '--check')));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
