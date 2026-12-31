// SPDX-License-Identifier: AGPL-3.0-or-later

// The design system's tokens are the one place where a colour, a shadow or a font is written
// (public/vendor/tokens.css, a copy: see scripts/sync-design.mjs). Everything this repository ships besides
// reads ROLES only: no colour, shadow or font literal, and no palette name (--mist, --leaf-deep, --paper…),
// in a stylesheet, in the page or in a script. Changing a colour in the design system then reaches this
// page with the next sync, and nothing here needs a second edit.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/** Files that may hold a colour, each with its reason. Anything else that ships is checked. */
const ALLOWED = {
  'public/favicon.svg': 'the logo: its colours are part of the drawing',
  'public/symbol-micro-on-dark.svg': 'the logo: its colours are part of the drawing',
};
/** Not text a colour could be written in. */
const SKIPPED = /\.(png|ico|json)$/;

function shipped(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (path === 'public/vendor') return [];
    return statSync(join(ROOT, path)).isDirectory() ? shipped(path) : [path];
  }).filter((path) => !SKIPPED.test(path));
}
const SOURCES = [...shipped('public'), ...shipped('src')];
const STYLESHEETS = SOURCES.filter((path) => path.endsWith('.css'));

// MARK: - The contract, read from the vendored tokens

const tokens = read('public/vendor/tokens.css');
const [paletteBlock, rolesBlock] = tokens.split(/\/\* -+ 2\. Roles \*\//);
const declared = (css) => [...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]);
const PALETTE = new Set(declared(paletteBlock));
const ROLES = new Set(declared(rolesBlock));

test('the vendored tokens still come as a palette, then roles', () => {
  assert.ok(rolesBlock, 'tokens.css lost its "2. Roles" heading: this check reads the two layers from it');
  for (const name of ['--mist', '--leaf-deep', '--paper', '--carrot']) assert.ok(PALETTE.has(name), name);
  for (const name of ['--ground', '--card', '--action', '--relief', '--font-display']) assert.ok(ROLES.has(name), name);
  assert.deepEqual([...PALETTE].filter((name) => ROLES.has(name)), []);
});

// MARK: - Literals

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])/gi;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
// Every CSS named colour. `transparent`, `currentColor` and `inherit` are not colours of the charter: allowed.
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood ' +
  'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey ' +
  'darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey ' +
  'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
  'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon ' +
  'lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue ' +
  'lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid ' +
  'mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
  'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff ' +
  'peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver ' +
  'skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow ' +
  'yellowgreen').split(' '));

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
/** `property: value` pairs of a stylesheet, custom properties included. */
const declarations = (css) => [...withoutComments(css).matchAll(/([a-z-]+)\s*:\s*([^;{}]+)[;}]/gi)].map((m) => [m[1].toLowerCase(), m[2].trim()]);
const words = (value) => value.toLowerCase().replace(/var\([^)]*\)/g, ' ').split(/[^a-z-]+/).filter(Boolean);

/** What a stylesheet writes that only tokens.css may write. */
function stylesheetLiterals(css) {
  const found = [];
  for (const [property, value] of declarations(css)) {
    const where = `${property}: ${value}`;
    if (value.match(HEX) || value.match(COLOUR_FUNCTION)) found.push(`colour literal in "${where}"`);
    const named = words(value).filter((word) => NAMED.has(word));
    if (named.length) found.push(`named colour ${named.join(', ')} in "${where}"`);
    if (/shadow$/.test(property) && value !== 'none' && !/var\(--/.test(value)) found.push(`shadow literal in "${where}"`);
    if (property === 'font-family' && !/^(inherit|var\(--font-[a-z]+\))$/.test(value)) found.push(`font literal in "${where}"`);
    if (property === 'font' && !/(^inherit|var\(--font-[a-z]+\))$/.test(value)) found.push(`font literal in "${where}"`);
  }
  return found;
}

test('the literal check catches what it is for', () => {
  const caught = (css) => stylesheetLiterals(css).length > 0;
  assert.ok(caught('a { color: #1f3d29; }'));
  assert.ok(caught('a { background: rgb(30 43 34 / 0.14); }'));
  assert.ok(caught('a { border: 1px solid white; }'));
  assert.ok(caught('a { box-shadow: 0 3px 10px black; }'));
  assert.ok(caught('a { box-shadow: 0 3px 10px 2px; }'));
  assert.ok(caught('a { font-family: Georgia, serif; }'));
  assert.ok(caught('a { font: 16px/1.5 Helvetica; }'));
  assert.ok(caught(':root { --mine: #fff; }'));
  assert.deepEqual(stylesheetLiterals('a { color: var(--text); background: transparent; box-shadow: 0 0 0 3px var(--glow); ' +
    'font: 16px/1.5 var(--font-body); white-space: nowrap; border-color: color-mix(in srgb, var(--text-soft) 45%, transparent); }'), []);
});

for (const path of STYLESHEETS) {
  test(`${path} writes no colour, shadow or font`, () => {
    assert.deepEqual(stylesheetLiterals(read(path)), []);
  });

  test(`${path} reads roles only, never a palette name`, () => {
    const css = withoutComments(read(path));
    // App-level roles and the parameters of the shared blocks: defined here, from design roles.
    const own = new Set(declared(css));
    for (const [, name] of css.matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
      assert.ok(!PALETTE.has(name), `${name} is a palette name: read the role that points at it`);
      assert.ok(ROLES.has(name) || own.has(name), `${name} is not a role of tokens.css nor defined in ${path}`);
    }
    for (const name of own) {
      assert.ok(!PALETTE.has(name) && !ROLES.has(name), `${name} redefines a design token: only the design system does`);
    }
  });
}

test('app-level roles are defined in one block of style.css', () => {
  const css = withoutComments(read('public/style.css'));
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => declared(m[2]).some((name) => !name.startsWith('--pn-')));
  assert.deepEqual(blocks.map((m) => m[1].trim()), [':root']);
});

for (const path of SOURCES.filter((source) => !source.endsWith('.css'))) {
  test(`${path} holds no colour and no palette name`, (t) => {
    if (ALLOWED[path]) return t.skip(ALLOWED[path]);
    const text = withoutComments(read(path));
    assert.deepEqual(text.match(HEX) ?? [], [], 'hex colour');
    assert.deepEqual(text.match(/\b(?:rgba?|hsla?|oklch|oklab)\(/gi) ?? [], [], 'colour function');
    assert.deepEqual([...text.matchAll(/--[a-z0-9-]+/g)].map((m) => m[0]).filter((name) => PALETTE.has(name)), [], 'palette name');
    // Colours set from markup or script: the CSP allows no inline style, and an SVG takes its colours from the stylesheet.
    assert.doesNotMatch(text, /\sstyle=|\.style\b|setAttribute\(\s*['"]style/, 'inline style');
    assert.doesNotMatch(text, /\b(?:fill|stroke|stop-color|flood-color|color)\s*[:=]\s*['"]/, 'colour attribute');
  });
}

test('the allow-list names files that ship', () => {
  for (const path of Object.keys(ALLOWED)) assert.ok(SOURCES.includes(relative(ROOT, join(ROOT, path))), path);
});
