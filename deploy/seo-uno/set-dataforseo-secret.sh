#!/usr/bin/env bash
# seo.uno: set DATAFORSEO_API_KEY on the Workers from DATAFORSEO_LOGIN and
# DATAFORSEO_PASSWORD. PREP / run-later only until Roman sends the values.
#
# The fork's adapter (src/server/lib/provider-access.ts, docs/DATAFORSEO_API_KEY.md)
# reads ONE secret: DATAFORSEO_API_KEY, the base64 of `login:password` (the
# DataForSEO email and API password, not the dashboard "API key" string).
# TREG_API_TOKEN is the alternative; when both are set, DATAFORSEO_API_KEY wins.
# There is no sandbox/live flag: live calls use https://api.dataforseo.com
# (hardcoded). The sandbox host is used only for free location validation.
#
# wrangler secret put creates a new Worker version and deploys it immediately
# (Cloudflare docs, Secrets). Our wrangler configs have workers_dev: false, so
# that deploy should keep the subdomain off; this script still re-checks both
# Workers and turns the subdomain off again if it is on. Official docs:
#   https://developers.cloudflare.com/workers/configuration/secrets/
#   https://developers.cloudflare.com/workers/wrangler/commands/workers/
#
# The audit Worker (build-seo-uno-audit) runs Site Audit Lighthouse via
# createDataforseoClient, so it gets the same secret. Both Workers share the
# KV namespace used by the daily cap.
#
# Usage (from the repo root, after the login and password exist):
#   deploy/seo-uno/set-dataforseo-secret.sh --dry-run --credentials /path/to/600-file
#   deploy/seo-uno/set-dataforseo-secret.sh --credentials /path/to/600-file
#
# The credentials file is `DATAFORSEO_LOGIN=...` and `DATAFORSEO_PASSWORD=...`
# (mode 600 or 400). Or export those two names in the environment instead.
# The Cloudflare token is loaded only inside a subshell from
# /workspace/seo-uno/.secrets/seo-uno-henry.env (CLOUDFLARE_API_TOKEN=$SEO_UNO_HENRY).
# Nothing is echoed: not the login, the password, the key, or the token.
set -euo pipefail

ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-2b1ac71c718e7fed0693288150a6a07f}"
APP_WORKER="build-seo-uno"
AUDIT_WORKER="build-seo-uno-audit"
TOKEN_FILE="/workspace/seo-uno/.secrets/seo-uno-henry.env"
API="https://api.cloudflare.com/client/v4"

DRY_RUN=0
CREDENTIALS_FILE=""

usage() {
  sed -n '1,36p' "$0" | sed 's/^# \?//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --credentials) CREDENTIALS_FILE="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *)
      if [[ -z "$CREDENTIALS_FILE" && -f "$1" ]]; then
        CREDENTIALS_FILE="$1"
        shift
      else
        echo "unknown argument: $1 (see --help)" >&2
        exit 2
      fi
      ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
APP_CONFIG="deploy/seo-uno/wrangler.app.jsonc"
AUDIT_CONFIG="deploy/seo-uno/wrangler.audit.jsonc"

log() { printf '[set-dataforseo-secret] %s\n' "$1"; }
stop() { printf '[set-dataforseo-secret] STOP: %s\n' "$1" >&2; exit 1; }

# Load login/password into this scope without printing them.
if [[ -n "$CREDENTIALS_FILE" ]]; then
  [[ -f "$CREDENTIALS_FILE" ]] || stop "credentials file not found."
  mode="$(stat -c '%a' "$CREDENTIALS_FILE" 2>/dev/null || true)"
  if [[ "$mode" != "600" && "$mode" != "400" ]]; then
    stop "credentials file must be mode 600 (or 400); found ${mode:-unknown}."
  fi
  # shellcheck disable=SC1090
  set -a
  # The file is expected to set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD only.
  . "$CREDENTIALS_FILE"
  set +a
fi

LOGIN="${DATAFORSEO_LOGIN-}"
PASSWORD="${DATAFORSEO_PASSWORD-}"
if [[ -z "$LOGIN" || -z "$PASSWORD" ]]; then
  stop "DATAFORSEO_LOGIN or DATAFORSEO_PASSWORD is missing. Pass --credentials <600-file> or export both names."
fi

# Build the key in a variable; never print it. openssl -A = no line wraps.
KEY="$(printf '%s' "${LOGIN}:${PASSWORD}" | openssl base64 -A)"
# Drop the raw parts as soon as the key exists.
unset LOGIN PASSWORD DATAFORSEO_LOGIN DATAFORSEO_PASSWORD

if ! printf '%s' "$KEY" | python3 -c 'import sys, base64; sys.exit(0 if b":" in base64.b64decode(sys.stdin.buffer.read()) else 1)'; then
  unset KEY
  stop "constructed DATAFORSEO_API_KEY is not base64 of login:password."
fi

if [[ $DRY_RUN -eq 1 ]]; then
  log "dry-run: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are present; the constructed DATAFORSEO_API_KEY looks like base64(login:password)."
  log "dry-run: would pipe DATAFORSEO_API_KEY to wrangler secret put on $APP_WORKER and $AUDIT_WORKER (workers_dev=false in both configs)."
  log "dry-run: would then re-check workers.dev on both Workers and turn it off if enabled. Not setting anything."
  unset KEY
  exit 0
fi

[[ -f "$TOKEN_FILE" ]] || stop "Cloudflare token file is missing: $TOKEN_FILE"

# Everything that talks to Cloudflare happens in this subshell so the token
# never lands in the parent environment.
set +e
(
  set -euo pipefail
  set -a
  # shellcheck disable=SC1090
  . "$TOKEN_FILE"
  set +a
  export CLOUDFLARE_API_TOKEN="${SEO_UNO_HENRY-}"
  export CLOUDFLARE_ACCOUNT_ID="$ACCOUNT_ID"
  unset SEO_UNO_HENRY
  [[ -n "${CLOUDFLARE_API_TOKEN-}" ]] || stop "SEO_UNO_HENRY is empty in the token file."
  export COREPACK_HOME="${COREPACK_HOME:-$HOME/.cache/corepack}"
  export WRANGLER_SEND_METRICS=false

  log "putting DATAFORSEO_API_KEY on $APP_WORKER (wrangler secret put deploys a new version; value not printed)."
  printf '%s' "$KEY" | pnpm exec wrangler secret put DATAFORSEO_API_KEY -c "$APP_CONFIG"
  log "putting DATAFORSEO_API_KEY on $AUDIT_WORKER (Lighthouse / site-audit workflow)."
  printf '%s' "$KEY" | pnpm exec wrangler secret put DATAFORSEO_API_KEY -c "$AUDIT_CONFIG"

  cf() { # cf METHOD PATH [body]
    local method="$1" path="$2" body="${3-}"
    if [[ -n "$body" ]]; then
      curl -sS -X "$method" -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
        -H "Content-Type: application/json" --data "$body" "$API$path"
    else
      curl -sS -X "$method" -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
        "$API$path"
    fi
  }
  ensure_workers_dev_off() { # ensure_workers_dev_off WORKER
    local worker="$1" body enabled
    body="$(cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$worker/subdomain")"
    # jq `//` treats JSON false as missing; use raw booleans only.
    if ! printf '%s' "$body" | jq -e '.success == true and (.result|type=="object")' >/dev/null; then
      stop "workers.dev status read failed on $worker."
    fi
    enabled="$(printf '%s' "$body" | jq -r '.result.enabled')"
    previews="$(printf '%s' "$body" | jq -r '.result.previews_enabled')"
    if [[ "$enabled" == "true" || "$previews" == "true" ]]; then
      log "workers.dev was enabled on $worker; turning it off."
      body="$(cf POST "/accounts/$ACCOUNT_ID/workers/scripts/$worker/subdomain" \
        '{"enabled":false,"previews_enabled":false}')"
      if ! printf '%s' "$body" | jq -e '.success == true' >/dev/null; then
        stop "failed to turn workers.dev off on $worker."
      fi
      body="$(cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$worker/subdomain")"
      enabled="$(printf '%s' "$body" | jq -r '.result.enabled // empty')"
    fi
    if [[ "$enabled" != "false" ]]; then
      stop "workers.dev is not enabled:false on $worker after the check (got ${enabled:-unknown})."
    fi
    log "workers.dev is enabled:false on $worker."
  }
  ensure_workers_dev_off "$APP_WORKER"
  ensure_workers_dev_off "$AUDIT_WORKER"
  log "done. DATAFORSEO_API_KEY is set on $APP_WORKER and $AUDIT_WORKER. workers.dev stays off."
)
status=$?
unset KEY
set -e
exit "$status"
