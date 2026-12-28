#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Runs once at container start, from nginx's /docker-entrypoint.d/. Points the page at the vault, the API and
# the Food Dataset named by VAULT_URL, API_URL and DATASET_URL: in the script it serves (app.js) and in the CSP's
# connect-src and form-action (nginx conf).
# Unset or empty, they are the official addresses and nothing is written, so the official image serves
# exactly the files and headers it was built with.
#
# Only whoever runs the container sets these, through its environment. Nothing a visitor sends (page URL,
# query, header) can change them: a link must never be able to point this page at another vault and collect
# a passphrase there, or at another dataset and collect a sign-in token.
#
# Usage: configure-addresses.sh [pristine dir] [served dir] [nginx conf]   (defaults: the image's paths)

set -eu

OFFICIAL_VAULT='https://vault.pocketnutrition.org'
OFFICIAL_API='https://api.pocketnutrition.org'
OFFICIAL_DATASET='https://community.pocketnutrition.org'
# The connect-src and form-action the image is built with (nginx.conf); test/addresses.test.js keeps them in step.
OFFICIAL_CONNECT_SRC="connect-src 'self' $OFFICIAL_VAULT $OFFICIAL_API;"
OFFICIAL_FORM_ACTION="form-action $OFFICIAL_DATASET;"

PRISTINE_DIR=${1:-/usr/share/vault-web}
SERVED_DIR=${2:-/usr/share/nginx/html}
CONF_FILE=${3:-/etc/nginx/conf.d/default.conf}

NL='
'
# A DNS name or IPv4 address, an optional port, an optional path: nothing that could close a JS string or a
# CSP directive (no quote, space, semicolon, comma, backslash), and no query, fragment or user name.
HOST='[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*'
TAIL='(:[0-9]{1,5})?(/[A-Za-z0-9._~-]+)*'

fail() {
  echo "vault-web: $*" >&2
  exit 1
}

# Sets CHECKED to the value without a trailing slash, or stops the container with the reason.
check_url() {
  name=$1
  value=$2
  case $value in
    *"$NL"*) fail "$name must be a single line" ;;
  esac
  value=${value%/}
  if printf '%s\n' "$value" | grep -Eq "^https://$HOST$TAIL\$"; then
    CHECKED=$value
  elif printf '%s\n' "$value" | grep -Eq "^http://(localhost|127\\.0\\.0\\.1)$TAIL\$"; then
    # Plain http only on this machine, to try the page against a local vault or API.
    CHECKED=$value
  else
    fail "$name must be an absolute https:// address such as https://vault.example.org (letters, digits," \
      "dots, hyphens, an optional port and path; http:// only for localhost or 127.0.0.1), got '$value'"
  fi
}

# scheme://host[:port] of a checked URL: the CSP allows the whole origin, as it does for the official ones.
origin() {
  rest=${1#*://}
  echo "${1%%://*}://${rest%%/*}"
}

# The pattern for sed, with the regex characters of a fixed literal escaped ("|" is the delimiter).
escape() {
  printf '%s' "$1" | sed 's/[].[*^$\\|]/\\&/g'
}

require() {
  count=$(grep -o -F -- "$2" "$1" | wc -l)
  [ "$((count))" -ge 1 ] || fail "$1 does not contain $2: this image cannot be configured"
}

check_url VAULT_URL "${VAULT_URL:-$OFFICIAL_VAULT}"
vault=$CHECKED
check_url API_URL "${API_URL:-$OFFICIAL_API}"
api=$CHECKED
check_url DATASET_URL "${DATASET_URL:-$OFFICIAL_DATASET}"
dataset=$CHECKED

if [ "$vault" = "$OFFICIAL_VAULT" ] && [ "$api" = "$OFFICIAL_API" ] && [ "$dataset" = "$OFFICIAL_DATASET" ]; then
  echo "vault-web: official vault, API and Food Dataset"
  exit 0
fi

connect_src="connect-src 'self' $(origin "$vault")"
if [ "$(origin "$api")" != "$(origin "$vault")" ]; then
  connect_src="$connect_src $(origin "$api")"
fi
connect_src="$connect_src;"
form_action="form-action $(origin "$dataset");"

# Always from the pristine copies, so a restarted container is configured again from the same start.
require "$PRISTINE_DIR/app.js" "\"$OFFICIAL_VAULT\""
require "$PRISTINE_DIR/app.js" "\"$OFFICIAL_API\""
require "$PRISTINE_DIR/app.js" "\"$OFFICIAL_DATASET\""
require "$PRISTINE_DIR/default.conf" "$OFFICIAL_CONNECT_SRC"
require "$PRISTINE_DIR/default.conf" "$OFFICIAL_FORM_ACTION"

sed -e "s|\"$(escape "$OFFICIAL_VAULT")\"|\"$vault\"|g" \
    -e "s|\"$(escape "$OFFICIAL_API")\"|\"$api\"|g" \
    -e "s|\"$(escape "$OFFICIAL_DATASET")\"|\"$dataset\"|g" \
    "$PRISTINE_DIR/app.js" > "$SERVED_DIR/app.js"
sed -e "s|$(escape "$OFFICIAL_CONNECT_SRC")|$connect_src|" \
    -e "s|$(escape "$OFFICIAL_FORM_ACTION")|$form_action|" \
    "$PRISTINE_DIR/default.conf" > "$CONF_FILE"

echo "vault-web: vault $vault, API $api, Food Dataset $dataset"
