#!/usr/bin/env bash
# seo.uno: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the app Worker.
#
# The fork's GSC and GA4 adapters (src/server/features/google/oauth-config.ts)
# read those two names only. The audit Worker (build-seo-uno-audit) does not
# read them, so this script does not put them there. Keyword Planner (PR #2)
# uses a server-level GOOGLE_ADS_REFRESH_TOKEN and is not deployed here.
#
# wrangler secret put creates a new Worker version and deploys it immediately
# (Cloudflare docs, Secrets). Our wrangler configs have workers_dev: false, so
# that deploy should keep the subdomain off; this script still re-checks the
# app and audit Workers and turns the subdomain off again if it is on.
#
# Usage (from the repo root):
#   deploy/seo-uno/set-google-oauth-secrets.sh --dry-run --credentials /path/to/600-file
#   deploy/seo-uno/set-google-oauth-secrets.sh --credentials /path/to/600-file
#
# The credentials file is `GOOGLE_CLIENT_ID=...` and `GOOGLE_CLIENT_SECRET=...`
# (mode 600 or 400). Or export those two names in the environment instead.
# The Cloudflare token is loaded only inside a subshell from
# /workspace/seo-uno/.secrets/seo-uno-henry.env (CLOUDFLARE_API_TOKEN=$SEO_UNO_HENRY).
# Nothing is echoed: not the client id, the client secret, or the token.
set -euo pipefail
set +x

ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-2b1ac71c718e7fed0693288150a6a07f}"
APP_WORKER="build-seo-uno"
AUDIT_WORKER="build-seo-uno-audit"
TOKEN_FILE="/workspace/seo-uno/.secrets/seo-uno-henry.env"
API="https://api.cloudflare.com/client/v4"

DRY_RUN=0
CREDENTIALS_FILE=""

usage() {
  sed -n '1,26p' "$0" | sed 's/^# \?//'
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

log() { printf '[set-google-oauth-secrets] %s\n' "$1"; }
stop() { printf '[set-google-oauth-secrets] STOP: %s\n' "$1" >&2; exit 1; }

# Load client id/secret into this scope without printing them.
if [[ -n "$CREDENTIALS_FILE" ]]; then
  [[ -f "$CREDENTIALS_FILE" ]] || stop "credentials file not found."
  mode="$(stat -c '%a' "$CREDENTIALS_FILE" 2>/dev/null || true)"
  if [[ "$mode" != "600" && "$mode" != "400" ]]; then
    stop "credentials file must be mode 600 (or 400); found ${mode:-unknown}."
  fi
  set +x
  # shellcheck disable=SC1090
  set -a
  # shellcheck disable=SC1090
  . "$CREDENTIALS_FILE"
  set +a
fi

CLIENT_ID="${GOOGLE_CLIENT_ID-}"
CLIENT_SECRET="${GOOGLE_CLIENT_SECRET-}"
if [[ -z "$CLIENT_ID" || -z "$CLIENT_SECRET" ]]; then
  stop "GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing. Pass --credentials <600-file> or export both names."
fi
# Names stay in the environment only until we pipe them; never print lengths
# next to values. Presence is enough for the dry-run message.
ID_LEN=${#CLIENT_ID}
SECRET_LEN=${#CLIENT_SECRET}
if [[ "$ID_LEN" -lt 8 || "$SECRET_LEN" -lt 8 ]]; then
  stop "GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET looks too short."
fi

if [[ $DRY_RUN -eq 1 ]]; then
  log "dry-run: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are present."
  log "dry-run: would pipe GOOGLE_CLIENT_ID then GOOGLE_CLIENT_SECRET to wrangler secret put on $APP_WORKER only (audit Worker does not read them)."
  log "dry-run: would then re-check workers.dev on $APP_WORKER and $AUDIT_WORKER and turn it off if enabled. Not setting anything."
  unset CLIENT_ID CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET
  exit 0
fi

[[ -f "$TOKEN_FILE" ]] || stop "Cloudflare token file is missing: $TOKEN_FILE"

# Everything that talks to Cloudflare happens in this subshell so the token
# never lands in the parent environment.
set +e
(
  set -euo pipefail
  set +x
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

  log "putting GOOGLE_CLIENT_ID on $APP_WORKER (wrangler secret put deploys a new version; value not printed)."
  printf '%s' "$CLIENT_ID" | pnpm exec wrangler secret put GOOGLE_CLIENT_ID -c "$APP_CONFIG"
  log "putting GOOGLE_CLIENT_SECRET on $APP_WORKER (value not printed)."
  printf '%s' "$CLIENT_SECRET" | pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET -c "$APP_CONFIG"
  log "skipping $AUDIT_WORKER: it does not read GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET."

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
    local worker="$1" body enabled previews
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
      enabled="$(printf '%s' "$body" | jq -r '.result.enabled')"
      previews="$(printf '%s' "$body" | jq -r '.result.previews_enabled')"
    fi
    if [[ "$enabled" != "false" || "$previews" != "false" ]]; then
      stop "workers.dev is not enabled:false/previews_enabled:false on $worker after the check (got enabled=${enabled:-unknown} previews=${previews:-unknown})."
    fi
    log "workers.dev is enabled:false and previews_enabled:false on $worker."
  }
  ensure_workers_dev_off "$APP_WORKER"
  ensure_workers_dev_off "$AUDIT_WORKER"
  log "done. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set on $APP_WORKER. workers.dev stays off."
)
status=$?
unset CLIENT_ID CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET
set -e
exit "$status"
