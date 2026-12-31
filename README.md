# Pocket Nutrition — Vault Web

A read-only web viewer for your [Pocket Nutrition](https://pocketnutrition.org) vault: it decrypts your
journal in your browser, never on a server. The official page is
[me.pocketnutrition.org](https://me.pocketnutrition.org).

Log in with your username and passphrase to see your journal and to export the journal as CSV.

## What it shows

- **Journal:** your meals, newest day first, with each day's totals, and an export of the journal as CSV (one row
  per ingredient).
- **Daily targets**, when the app has them set up, read-only: rings on each day, a day detail, the week, a trend
  for one nutrient and how each target is calculated.
- Two-factor login (authenticator code or recovery code) when the account has it, and English or French
  according to the browser's language.

## How your data is protected

Your data is end-to-end encrypted. This page derives your keys and decrypts **in your browser**: the
passphrase never leaves the tab, and the server only ever holds ciphertext it cannot read. Nothing is stored
in the browser, and the session ends when you log out, close the tab, or stay idle for 10 minutes.

To see the page without an account, log in with username `demo` and passphrase `demo`: it opens a fictional
journal shipped next to the page (`demo-vault.json`), decrypted the same way, without contacting the vault.

## Signing in to the Food Dataset site

The [Food Dataset site](https://community.pocketnutrition.org) needs a vault account for reports and votes, and never
asks for a passphrase itself. It opens this page with `#dataset-signin=<state>`; after the login, the page asks the
vault for a contributor token made for that site (one hour, proves a code and a role, opens nothing in the vault),
logs out and posts the token and the state back to `DATASET_URL`. The state is the site's own: it only accepts an answer to a sign-in
the same browser started.

## Develop

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Prerequisites

- Node.js 25 and npm (the version of the `node:25-alpine` image in the [Dockerfile](Dockerfile), which CI uses too;
  Node.js 22 or newer is enough to run the tests and the build locally)
- Docker, to build or run the container image (optional)
- Python 3.12 and a clone of [vault](https://github.com/pocket-nutrition/vault), only to run the integration test or
  to try the page against a local vault (optional)

## Quick start

```bash
git clone https://github.com/pocket-nutrition/vault-web.git
cd vault-web
./setup.sh          # checks Node and npm, then runs npm ci
npm test            # unit tests, plus an integration test when ../vault is there (see Testing)
npm run build       # dist/: one script, the stylesheets, the page and its 404, the third-party licences
```

Hosted as an nginx container (`Dockerfile`, `nginx.conf`: strict CSP, the only allowed network destinations
are the vault, the API and this origin for the demo file). The vault must list this origin in `VAULT_CORS_ORIGINS`, and the
API must allow it in CORS for `GET /reference-intakes`: the EFSA table the targets are computed from. That
request carries nothing about you; the table is kept in memory for the session and computed against here.

## Use your own vault and API

The image talks to the official vault, API and Food Dataset unless you give it other addresses when the container starts:

| Variable | Default | What it is |
| --- | --- | --- |
| `VAULT_URL` | `https://vault.pocketnutrition.org` | The vault the page logs in to and reads from |
| `API_URL` | `https://api.pocketnutrition.org` | The Nutrition API it fetches the reference table from (`GET /reference-intakes`) |
| `DATASET_URL` | `https://community.pocketnutrition.org` | The Food Dataset site it can sign people in to (see below) |

```sh
docker run -p 8080:80 -e VAULT_URL=https://vault.example.org -e API_URL=https://api.example.org <image>
```

At start, `docker/configure-addresses.sh` writes them into the served script and into the CSP's `connect-src`
and `form-action` (as origins: `https://host[:port]`). Unset or empty, nothing is rewritten and the image serves exactly what it was
built with. Each value must be an absolute `https://` address made of letters, digits, dots and hyphens, with an
optional port and path, and no trailing query, fragment, user name, quote, space, comma or semicolon; plain
`http://` is accepted only for `localhost` and `127.0.0.1`, to try the page on one machine. Any other value stops
the container with a message naming the variable. Rewriting needs a writable file system (the default for Docker).

Only the container's environment sets these addresses: the page never reads one from its URL or anything a
visitor sends, so a link cannot point a viewer at another vault to collect a passphrase, or at another site to collect a sign-in. Your vault must list
the viewer's origin in `VAULT_CORS_ORIGINS`, and your API must allow it in CORS.

```bash
docker build -t vault-web .             # runs npm ci, npm test and npm run build; needs no secrets
docker run --rm -p 8080:80 vault-web    # http://localhost:8080
```

Every release publishes the image `ghcr.io/pocket-nutrition/vault-web`, tagged `latest` and with its CalVer version
(for example `2026.11.1`):

```bash
docker run --rm -p 8080:80 ghcr.io/pocket-nutrition/vault-web
```

This is how the official page is hosted: nginx serves the built page on port 80 with the headers of `nginx.conf`
(strict CSP, no referrer, nothing cached). It speaks plain HTTP, so run it behind a TLS-terminating proxy. The
[vault](https://github.com/pocket-nutrition/vault) must list the origin the page is served from in
`VAULT_CORS_ORIGINS`, and the [API](https://github.com/pocket-nutrition/api) must allow it in CORS for
`GET /reference-intakes`: the EFSA table the targets are computed from.

## Trying a build against a local vault

`VAULT_URL` and `API_URL` can also be set when you run `npm run build`, to try your own build of the page against a
vault and an API on your machine: see [CONTRIBUTING.md](CONTRIBUTING.md). For a deployed page, set them on the
container instead (see "Use your own vault and API" above), so that the CSP follows.

## Testing

```bash
npm test                          # node --test "test/*.test.js"
node --test test/crypto.test.js   # one file
```

Two tests are skipped unless a sibling checkout sits next to this repository:

- `test/integration.test.js` starts a real vault from `../vault` (a clone of
  [vault](https://github.com/pocket-nutrition/vault) with a `.venv`) and reads an account back through this
  viewer's code.
- `test/vectors.test.js` compares `test/vectors/` with `../contracts`.

The target calculation (`src/targets/`) is a port of the sandbox reference and runs the shared vector suites of
[contracts](https://github.com/pocket-nutrition/contracts), copied in `test/vectors/` (version in
`CONTRACTS_VERSION`). `test/test-vectors.json` holds the vault protocol's known answers, which `src/crypto.js` must
reproduce.

## Documentation

The vault protocol (keys,
records, threat model) is described in `docs/PROTOCOL.md` of the [vault](https://github.com/pocket-nutrition/vault)
repository.

## Using a coding agent

This project includes an [AGENTS.md](AGENTS.md) that gives coding agents the commands, the layout and the invariants
that protect your data.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, testing expectations, the invariants and the PR
workflow.

## License

This project is licensed under the GNU Affero General Public License v3.0 (`AGPL-3.0-or-later`): see
[LICENSE](LICENSE). The files in `test/vectors/` are vendored unchanged from
[contracts](https://github.com/pocket-nutrition/contracts) and stay under the MPL-2.0. The built page bundles
[libsodium.js](https://github.com/jedisct1/libsodium.js) (ISC license); the build writes the licence of
every bundled package to `dist/THIRD-PARTY-LICENSES.txt`, served next to `app.js`.
