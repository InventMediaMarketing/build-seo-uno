#!/usr/bin/env bash
# seo.uno fork: idempotent provisioning for the build-seo-uno base deploy.
#
# Order (each step is safe to re-run):
#   1. D1 seo-uno-db: use --d1-id, else find by name, else the known id. Never creates a DB.
#   2. Bind that D1 id in wrangler.app.jsonc / wrangler.audit.jsonc.
#   3. Apply D1 migrations with `wrangler d1 migrations apply` (skipped if none pending).
#   4. Build the Workers (vite build --mode selfhost).
#   5. Cloudflare Access: One-time PIN IdP, one allow policy (two emails),
#      self-hosted app on build-seo-uno.inventmedia.workers.dev
#      (+ app.seo.uno when the seo.uno zone is active).
#   6. Deploy audit worker, then app worker (workers_dev=false in config).
#   7. Stage TEAM_DOMAIN + POLICY_AUD with `wrangler versions secret put`
#      (new version, not deployed).
#   8. Re-enable the workers.dev route for the app ONLY if the Access app exists.
#   9. Curl-verify an unauthenticated GET / and /api/health are 302 to
#      *.cloudflareaccess.com. Otherwise turn the route back off and exit 1.
#  10. Optionally attach app.seo.uno as a custom domain (only if zone active
#      and the Access app covers app.seo.uno), then verify the redirect.
#
# Token: read from the env var named by --token-env (default
# CLOUDFLARE_API_TOKEN). The token is never printed.
#
# Usage:
#   deploy/seo-uno/provision.sh --dry-run
#   deploy/seo-uno/provision.sh [--token-env seo-uno-henry] [--d1-id <id>]
#                               [--attach-custom-domain] [--skip-build]
#                               [--skip-deploy]
#
# On any permission error the exact Cloudflare error is printed and the
# script stops. Nothing is made public without Access.
set -euo pipefail

ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-2b1ac71c718e7fed0693288150a6a07f}"
APP_WORKER="build-seo-uno"
AUDIT_WORKER="build-seo-uno-audit"
WORKERS_HOST="build-seo-uno.inventmedia.workers.dev"
CUSTOM_HOST="app.seo.uno"
ZONE_ID="3d5780455a82c0f7885750880d65f7e6"
D1_NAME="seo-uno-db"
KNOWN_D1_ID="7f9373e4-eb30-4bd3-8937-56c8af4be8e0" # created by Roman, Dec 4
ALLOW_EMAILS=("giaco.garbareno@gmail.com" "giacomo@invent.media")
ACCESS_APP_NAME="seo.uno (build-seo-uno)"
ACCESS_POLICY_NAME="seo.uno allow Giaco"
OTP_IDP_NAME="One-time PIN"
API="https://api.cloudflare.com/client/v4"

DRY_RUN=0
TOKEN_ENV_NAME="CLOUDFLARE_API_TOKEN"
D1_ID_ARG=""
ATTACH_CUSTOM_DOMAIN=0
SKIP_BUILD=0
SKIP_DEPLOY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --token-env) TOKEN_ENV_NAME="$2"; shift 2 ;;
    --d1-id) D1_ID_ARG="$2"; shift 2 ;;
    --attach-custom-domain) ATTACH_CUSTOM_DOMAIN=1; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --skip-deploy) SKIP_DEPLOY=1; shift ;;
    -h|--help) sed -n '1,30p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
APP_CONFIG="deploy/seo-uno/wrangler.app.jsonc"
AUDIT_CONFIG="deploy/seo-uno/wrangler.audit.jsonc"

TOKEN="${!TOKEN_ENV_NAME-}"
if [[ -z "$TOKEN" ]]; then
  echo "STOP: env var $TOKEN_ENV_NAME is not set (pass --token-env <NAME>)." >&2
  exit 1
fi
export CLOUDFLARE_API_TOKEN="$TOKEN"   # wrangler reads this; never echoed
export CLOUDFLARE_ACCOUNT_ID="$ACCOUNT_ID"
export WRANGLER_SEND_METRICS=false
HTTP_FILE="$(mktemp)"
trap 'rm -f "$HTTP_FILE"' EXIT

log()  { printf '[provision] %s\n' "$*"; }
stop() { printf '[provision] STOP: %s\n' "$*" >&2; exit 1; }

# cf METHOD PATH [JSON_BODY] -> prints body; sets CF_HTTP
cf() {
  local method="$1" path="$2" body="${3-}"
  local out
  if [[ -n "$body" ]]; then
    out="$(curl -sS -X "$method" -H "Authorization: Bearer $TOKEN" \
      -H "Content-Type: application/json" --data "$body" \
      -w '\n%{http_code}' "$API$path")"
  else
    out="$(curl -sS -X "$method" -H "Authorization: Bearer $TOKEN" \
      -w '\n%{http_code}' "$API$path")"
  fi
  printf '%s' "${out##*$'\n'}" > "$HTTP_FILE"
  printf '%s' "${out%$'\n'*}"
}
CF_HTTP() { cat "$HTTP_FILE" 2>/dev/null || echo none; }

cf_errors() { jq -c '[.errors[]? | {code, message}]' <<<"$1" 2>/dev/null || echo '[]'; }
cf_ok() { jq -e '.success == true' >/dev/null 2>&1 <<<"$1"; }

require_ok() { # require_ok LABEL BODY
  if ! cf_ok "$2"; then
    stop "$1 failed (HTTP $(CF_HTTP)): $(cf_errors "$2")"
  fi
}

# ---------------------------------------------------------------- 1. D1
D1_ID=""
if [[ -n "$D1_ID_ARG" ]]; then
  D1_ID="$D1_ID_ARG"
  log "D1: using --d1-id $D1_ID"
else
  body="$(cf GET "/accounts/$ACCOUNT_ID/d1/database?name=$D1_NAME&per_page=100")"
  if cf_ok "$body"; then
    D1_ID="$(jq -r --arg n "$D1_NAME" '[.result[]? | select(.name == $n) | .uuid] | .[0] // empty' <<<"$body")"
    if [[ -n "$D1_ID" ]]; then
      log "D1: found '$D1_NAME' by name: $D1_ID"
      if [[ "$D1_ID" != "$KNOWN_D1_ID" ]]; then
        log "D1: WARNING name '$D1_NAME' resolved to $D1_ID, expected $KNOWN_D1_ID."
      fi
    else
      D1_ID="$KNOWN_D1_ID"
      log "D1: list succeeded but no DB named '$D1_NAME'; using known id $D1_ID. This script never creates a D1 database."
    fi
  else
    log "D1: list failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
    D1_ID="$KNOWN_D1_ID"
    log "D1: falling back to the known id $D1_ID (seo-uno-db, created by Roman). This script never creates a D1 database."
  fi
fi

# ---------------------------------------------------------------- 2. bind D1 id
bind_d1() {
  local file="$1"
  if grep -q "\"database_id\": \"$D1_ID\"" "$file"; then
    log "config: $file already binds D1 $D1_ID"
    return
  fi
  if [[ $DRY_RUN -eq 1 ]]; then
    log "config: would write D1 $D1_ID into $file (dry-run)"
    return
  fi
  if grep -q '"database_id"' "$file"; then
    sed -i -E "s/\"database_id\": \"[^\"]*\"/\"database_id\": \"$D1_ID\"/" "$file"
  else
    stop "config: $file has no d1_databases block; add one before running."
  fi
  log "config: wrote D1 $D1_ID into $file"
}
bind_d1 "$APP_CONFIG"
bind_d1 "$AUDIT_CONFIG"

# ---------------------------------------------------------------- 3. migrations
if [[ $DRY_RUN -eq 1 ]]; then
  log "migrations: would run: wrangler d1 migrations list DB --remote -c $APP_CONFIG (dry-run, read-only)"
  if out="$(pnpm exec wrangler d1 migrations list DB --remote -c "$APP_CONFIG" 2>&1)"; then
    if grep -qiE "No migrations to apply|✅" <<<"$out"; then
      log "migrations: none pending"
    else
      log "migrations: $(grep -cE '\.sql' <<<"$out" || true) pending migration file(s)"
    fi
  else
    err="$(sed 's/\x1b\[[0-9;]*m//g' <<<"$out" | grep -E "\[code: [0-9]+\]" | head -1 | sed 's/^[[:space:]]*//' || true)"
    log "migrations: cannot list remotely: ${err:-see wrangler output}"
  fi
else
  log "migrations: applying with wrangler d1 migrations apply DB --remote"
  pnpm exec wrangler d1 migrations apply DB --remote -c "$APP_CONFIG" \
    || stop "migrations failed (see output above)."
fi

# ---------------------------------------------------------------- 4. build
if [[ $SKIP_BUILD -eq 1 ]]; then
  log "build: skipped (--skip-build)"
elif [[ $DRY_RUN -eq 1 ]]; then
  log "build: would run pnpm build:report-widgets && pnpm vite build --mode selfhost (dry-run)"
else
  pnpm build:report-widgets && pnpm vite build --mode selfhost || stop "build failed."
fi

# ---------------------------------------------------------------- 5. Access
ZONE_STATUS="$(cf GET "/zones/$ZONE_ID" | jq -r '.result.status // "unknown"')"
log "zone seo.uno ($ZONE_ID): status=$ZONE_STATUS"
HOSTS=("$WORKERS_HOST")
if [[ "$ZONE_STATUS" == "active" ]]; then HOSTS+=("$CUSTOM_HOST"); fi

OTP_ID=""
body="$(cf GET "/accounts/$ACCOUNT_ID/access/identity_providers")"
if ! cf_ok "$body"; then
  stop "Access identity providers read failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
fi
OTP_ID="$(jq -r '[.result[]? | select(.type == "onetimepin") | .id] | .[0] // empty' <<<"$body")"
if [[ -z "$OTP_ID" ]]; then
  if [[ $DRY_RUN -eq 1 ]]; then
    log "Access: no One-time PIN IdP; would create it (dry-run)."
  else
    body="$(cf POST "/accounts/$ACCOUNT_ID/access/identity_providers" \
      "{\"name\":\"$OTP_IDP_NAME\",\"type\":\"onetimepin\",\"config\":{}}")"
    require_ok "One-time PIN IdP create" "$body"
    OTP_ID="$(jq -r '.result.id' <<<"$body")"
    log "Access: created One-time PIN IdP"
  fi
else
  log "Access: One-time PIN IdP exists"
fi

include_json="$(printf '%s\n' "${ALLOW_EMAILS[@]}" | jq -R '{email: {email: .}}' | jq -sc .)"
POLICY_ID=""
body="$(cf GET "/accounts/$ACCOUNT_ID/access/policies")"
require_ok "Access policies read" "$body"
POLICY_ID="$(jq -r --arg n "$ACCESS_POLICY_NAME" '[.result[]? | select(.name == $n) | .id] | .[0] // empty' <<<"$body")"
if [[ -n "$POLICY_ID" ]]; then
  if [[ $DRY_RUN -eq 1 ]]; then
    log "Access: policy '$ACCESS_POLICY_NAME' exists ($POLICY_ID); would reconcile the two emails (dry-run)."
  else
    body="$(cf PUT "/accounts/$ACCOUNT_ID/access/policies/$POLICY_ID" \
      "{\"name\":\"$ACCESS_POLICY_NAME\",\"decision\":\"allow\",\"include\":$include_json}")"
    require_ok "Access policy update" "$body"
    log "Access: policy reconciled ($POLICY_ID)"
  fi
elif [[ $DRY_RUN -eq 1 ]]; then
  log "Access: would create policy '$ACCESS_POLICY_NAME' with ${#ALLOW_EMAILS[@]} emails (dry-run)."
else
  body="$(cf POST "/accounts/$ACCOUNT_ID/access/policies" \
    "{\"name\":\"$ACCESS_POLICY_NAME\",\"decision\":\"allow\",\"include\":$include_json}")"
  require_ok "Access policy create" "$body"
  POLICY_ID="$(jq -r '.result.id' <<<"$body")"
  log "Access: created policy $POLICY_ID"
fi

destinations_json="$(printf '%s\n' "${HOSTS[@]}" | jq -R '{type: "public", uri: .}' | jq -sc .)"
APP_ID=""
POLICY_AUD=""
body="$(cf GET "/accounts/$ACCOUNT_ID/access/apps?per_page=100")"
require_ok "Access apps read" "$body"
APP_ID="$(jq -r --arg h "$WORKERS_HOST" --arg n "$ACCESS_APP_NAME" \
  '[.result[]? | select(.name == $n or .domain == $h or ((.destinations // []) | map(.uri) | index($h))) | .id] | .[0] // empty' <<<"$body")"
app_payload() {
  jq -nc --arg name "$ACCESS_APP_NAME" --arg domain "$WORKERS_HOST" \
    --argjson dest "$destinations_json" --arg policy "$POLICY_ID" --arg idp "$OTP_ID" \
    '{type:"self_hosted", name:$name, domain:$domain, destinations:$dest,
      session_duration:"24h",
      policies: (if $policy == "" then [] else [{id:$policy, precedence:1}] end),
      allowed_idps: (if $idp == "" then [] else [{id:$idp}] end),
      auto_redirect_to_identity: true}'
}
if [[ -n "$APP_ID" ]]; then
  POLICY_AUD="$(jq -r --arg id "$APP_ID" '.result[] | select(.id == $id) | .aud // empty' <<<"$body")"
  if [[ $DRY_RUN -eq 1 ]]; then
    log "Access: app exists ($APP_ID); would reconcile hostnames: ${HOSTS[*]} (dry-run)."
  else
    body="$(cf PUT "/accounts/$ACCOUNT_ID/access/apps/$APP_ID" "$(app_payload)")"
    require_ok "Access app update" "$body"
    POLICY_AUD="$(jq -r '.result.aud // empty' <<<"$body")"
    log "Access: app reconciled ($APP_ID)"
  fi
elif [[ $DRY_RUN -eq 1 ]]; then
  log "Access: would create self-hosted app '$ACCESS_APP_NAME' for: ${HOSTS[*]} (dry-run)."
else
  body="$(cf POST "/accounts/$ACCOUNT_ID/access/apps" "$(app_payload)")"
  require_ok "Access app create" "$body"
  APP_ID="$(jq -r '.result.id' <<<"$body")"
  POLICY_AUD="$(jq -r '.result.aud // empty' <<<"$body")"
  log "Access: created app $APP_ID"
fi

# Team domain (Zero Trust organization).
TEAM_DOMAIN=""
body="$(cf GET "/accounts/$ACCOUNT_ID/access/organizations")"
if cf_ok "$body"; then
  auth_domain="$(jq -r '.result.auth_domain // empty' <<<"$body")"
  [[ -n "$auth_domain" ]] && TEAM_DOMAIN="https://${auth_domain}"
  log "Access: team domain read"
else
  log "Access: organization read failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
fi

ACCESS_READY=0
if [[ -n "$APP_ID" && -n "$POLICY_AUD" && -n "$TEAM_DOMAIN" ]]; then ACCESS_READY=1; fi

# ---------------------------------------------------------------- 6. deploy
# Both configs have "workers_dev": false, so a deploy does not open workers.dev.
if [[ $DRY_RUN -eq 1 ]]; then
  log "deploy: would deploy $AUDIT_WORKER then $APP_WORKER with workers_dev=false (dry-run)."
elif [[ $SKIP_DEPLOY -eq 1 ]]; then
  log "deploy: skipped (--skip-deploy)."
else
  pnpm exec wrangler deploy -c "$AUDIT_CONFIG" || stop "audit worker deploy failed."
  pnpm exec wrangler deploy -c "$APP_CONFIG" || stop "app worker deploy failed."
  log "deploy: deployed $AUDIT_WORKER and $APP_WORKER (workers_dev=false)."
fi

# ---------------------------------------------------------------- 7. Worker auth secrets
# Set with `wrangler versions secret put` so a new VERSION is created but NOT
# deployed; it goes live with the next deploy (step 6 on a later run).
if [[ $DRY_RUN -eq 1 ]]; then
  log "secrets: would set TEAM_DOMAIN and POLICY_AUD on $APP_WORKER once known (dry-run; values not printed)."
  log "secrets: Access ready = $ACCESS_READY (app id, AUD and team domain all known)"
elif [[ $SKIP_DEPLOY -eq 1 ]]; then
  log "secrets: skipped (--skip-deploy); nothing changed on the Worker."
elif [[ $ACCESS_READY -eq 1 ]]; then
  printf '%s' "$TEAM_DOMAIN" | pnpm exec wrangler versions secret put TEAM_DOMAIN -c "$APP_CONFIG" >/dev/null \
    || stop "setting TEAM_DOMAIN failed."
  printf '%s' "$POLICY_AUD" | pnpm exec wrangler versions secret put POLICY_AUD -c "$APP_CONFIG" >/dev/null \
    || stop "setting POLICY_AUD failed."
  log "secrets: TEAM_DOMAIN and POLICY_AUD saved on $APP_WORKER as a new, undeployed version (values not printed)."
  log "secrets: they go live only when that version is deployed (dashboard: Workers > $APP_WORKER > Deployments)."
else
  log "secrets: Access app/AUD/team domain incomplete; Worker auth secrets not set. workers.dev stays off."
fi

# ---------------------------------------------------------------- helpers for route
set_route() { # set_route true|false
  local body
  body="$(cf POST "/accounts/$ACCOUNT_ID/workers/scripts/$APP_WORKER/subdomain" \
    "{\"enabled\":$1,\"previews_enabled\":false}")"
  require_ok "workers.dev route change" "$body"
}
route_state() {
  cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$APP_WORKER/subdomain" | jq -c '.result'
}
verify_access_redirect() { # verify_access_redirect URL -> 0 if 302/303 to *.cloudflareaccess.com
  local url="$1" hdr status loc
  hdr="$(curl -sS -o /dev/null -D - --max-time 30 "$url" || true)"
  status="$(awk 'toupper($1) ~ /^HTTP/ {code=$2} END {print code}' <<<"$hdr")"
  loc="$(awk 'tolower($1) == "location:" {print $2}' <<<"$hdr" | tr -d '\r' | tail -1)"
  printf '[provision] verify %s -> HTTP %s Location: %s\n' "$url" "${status:-none}" "${loc:-none}"
  [[ "$status" =~ ^30[2378]$ ]] && [[ "$loc" =~ ^https://[a-z0-9-]+\.cloudflareaccess\.com/ ]]
}

log "route: current $APP_WORKER workers.dev state: $(route_state)"

# ---------------------------------------------------------------- 8-9. route + verify
if [[ $DRY_RUN -eq 1 ]]; then
  log "route: dry-run. Would enable workers.dev only if Access is ready (Access ready = $ACCESS_READY), then verify."
  for p in / /api/health; do verify_access_redirect "https://$WORKERS_HOST$p" || true; done
elif [[ $ACCESS_READY -ne 1 ]]; then
  stop "Access app not confirmed; leaving workers.dev off."
else
  set_route true
  log "route: workers.dev enabled for $APP_WORKER; verifying Access..."
  sleep 20
  ok=1
  for p in / /api/health; do
    verify_access_redirect "https://$WORKERS_HOST$p" || ok=0
  done
  if [[ $ok -ne 1 ]]; then
    set_route false
    stop "unauthenticated request was not redirected to Cloudflare Access; workers.dev turned back off."
  fi
  log "route: Access redirect verified on workers.dev."
fi

# ---------------------------------------------------------------- 10. custom domain
if [[ $ATTACH_CUSTOM_DOMAIN -eq 1 ]]; then
  if [[ "$ZONE_STATUS" != "active" ]]; then
    log "custom domain: zone not active ($ZONE_STATUS); not attaching $CUSTOM_HOST."
  elif [[ $DRY_RUN -eq 1 ]]; then
    log "custom domain: would attach $CUSTOM_HOST to $APP_WORKER (dry-run)."
  elif [[ $ACCESS_READY -ne 1 ]]; then
    stop "custom domain: Access app not confirmed; not attaching $CUSTOM_HOST."
  else
    body="$(cf GET "/accounts/$ACCOUNT_ID/workers/domains?hostname=$CUSTOM_HOST")"
    if cf_ok "$body" && jq -e --arg s "$APP_WORKER" '[.result[]? | select(.service == $s)] | length > 0' >/dev/null <<<"$body"; then
      log "custom domain: $CUSTOM_HOST already attached to $APP_WORKER"
    else
      body="$(cf PUT "/accounts/$ACCOUNT_ID/workers/domains" \
        "{\"hostname\":\"$CUSTOM_HOST\",\"service\":\"$APP_WORKER\",\"zone_id\":\"$ZONE_ID\"}")"
      require_ok "custom domain attach" "$body"
      log "custom domain: attached $CUSTOM_HOST"
    fi
    sleep 30
    ok=1
    for p in / /api/health; do
      verify_access_redirect "https://$CUSTOM_HOST$p" || ok=0
    done
    if [[ $ok -ne 1 ]]; then
      stop "custom domain $CUSTOM_HOST did not redirect to Access. Review in the dashboard before sharing the URL."
    fi
  fi
else
  log "custom domain: skipped (pass --attach-custom-domain)."
fi

log "done."
