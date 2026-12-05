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
#   6. Write TEAM_DOMAIN + POLICY_AUD into wrangler.app.jsonc vars (plain vars,
#      not secrets). The audit Worker does not read these, so it is left alone.
#   7. Deploy audit worker, then app worker (workers_dev=false in config), so
#      a single run goes live with the Access vars and no dashboard step.
#   8. If the app Worker has no BETTER_AUTH_SECRET, generate a 48-character
#      value on the box and pipe it to `wrangler secret put` (after deploy,
#      so workers.dev stays off). Never print, store or commit it.
#      GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set separately with
#      deploy/seo-uno/set-google-oauth-secrets.sh (not this script).
#      KEYWORDS_EVERYWHERE_API_KEY stays unset until collected separately;
#      the app renders without it.
#   9. workers.dev STAYS OFF (Roman's DoD, Dec 4 3:05 PM ET). The script never
#      enables it; --no-workers-dev is the default and makes that explicit. If
#      it is found enabled, the script turns it back off. app.seo.uno behind
#      Access is the only way in. The Access app may still list the workers.dev
#      hostname as defense in depth.
#  11. With --attach-custom-domain: re-check the zone is active, confirm the
#      Access app covers app.seo.uno, attach the Workers custom domain (the
#      only allowed DNS change is the record this attach creates), curl-verify
#      the 302, and detach + exit 1 if it is not a redirect.
#
# Token: read from the env var named by --token-env (default
# CLOUDFLARE_API_TOKEN). The token is never printed.
#
# Usage:
#   deploy/seo-uno/provision.sh --dry-run
#   deploy/seo-uno/provision.sh [--token-env seo-uno-henry] [--d1-id <id>]
#                               [--attach-custom-domain] [--skip-build]
#                               [--skip-deploy] [--no-workers-dev]
#   workers.dev is never enabled (default). --no-workers-dev is accepted to
#   make that explicit.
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
NO_WORKERS_DEV=1   # default: never enable workers.dev

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --token-env) TOKEN_ENV_NAME="$2"; shift 2 ;;
    --d1-id) D1_ID_ARG="$2"; shift 2 ;;
    --attach-custom-domain) ATTACH_CUSTOM_DOMAIN=1; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --skip-deploy) SKIP_DEPLOY=1; shift ;;
    --no-workers-dev) NO_WORKERS_DEV=1; shift ;;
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
export COREPACK_HOME="${COREPACK_HOME:-$HOME/.cache/corepack}"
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

cf_errors() { jq -c '{errors: [.errors[]? | {code, message}], messages: [.messages[]? | if type == "object" then (.message // .) else . end]}' <<<"$1" 2>/dev/null || echo '[]'; }
cf_ok() { jq -e '.success == true' >/dev/null 2>&1 <<<"$1"; }

require_ok() { # require_ok LABEL BODY
  if ! cf_ok "$2"; then
    stop "$1 failed (HTTP $(CF_HTTP)): $(cf_errors "$2")"
  fi
}

# Upsert a string value in the top-level "vars" object of a wrangler JSONC file.
# Does not print the value. Preserves comments and trailing commas.
upsert_wrangler_var() {
  local file="$1" key="$2" value="$3"
  python3 - "$file" "$key" "$value" <<'UPSERT_PY'
import json, re, sys

path, key, value = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(path, encoding="utf-8").read()
jv = json.dumps(value)
pat = re.compile(r'("' + re.escape(key) + r'"\s*:\s*)"(?:\\.|[^"\\])*"')
if pat.search(text):
    text, _ = pat.subn(lambda m: m.group(1) + jv, text, count=1)
    open(path, "w", encoding="utf-8").write(text)
    sys.exit(0)
m = re.search(r'"vars"\s*:\s*\{', text)
if not m:
    sys.exit(f"no vars block in {path}")
start, end = m.end(), text.find("}", m.end())
if end < 0:
    sys.exit(f"unclosed vars block in {path}")
block = text[start:end]
stripped = block.rstrip()
if stripped and not stripped.endswith(","):
    block = re.sub(r'("(?:\\.|[^"\\])*")(\s*)$', r"\1,\2", block, count=1)
indent_m = re.search(r"\n([ \t]+)\"", block)
indent = indent_m.group(1) if indent_m else "    "
insert = f'\n{indent}"{key}": {jv},'
close_m = re.search(r"(\n[ \t]*)$", block)
close_prefix = close_m.group(1) if close_m else "\n  "
text = text[:start] + block.rstrip() + insert + close_prefix + text[end:]
open(path, "w", encoding="utf-8").write(text)
UPSERT_PY
}

read_zone() {
  ZONE_BODY="$(cf GET "/zones/$ZONE_ID")"
  if ! cf_ok "$ZONE_BODY"; then
    ZONE_STATUS="unknown"
    ZONE_ACTIVATED=""
    ZONE_PLAN=""
    ZONE_NS=""
    log "zone seo.uno ($ZONE_ID): read failed (HTTP $(CF_HTTP)): $(cf_errors "$ZONE_BODY")"
    return 1
  fi
  ZONE_STATUS="$(jq -r '.result.status // "unknown"' <<<"$ZONE_BODY")"
  ZONE_ACTIVATED="$(jq -r '.result.activated_on // empty' <<<"$ZONE_BODY")"
  ZONE_PLAN="$(jq -r '.result.plan.name // empty' <<<"$ZONE_BODY")"
  ZONE_NS="$(jq -r '[.result.name_servers[]?] | join(", ")' <<<"$ZONE_BODY")"
  log "zone seo.uno ($ZONE_ID): status=$ZONE_STATUS activated_on=${ZONE_ACTIVATED:-unknown} plan=${ZONE_PLAN:-unknown} nameservers=${ZONE_NS:-unknown}"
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
  log "build: would run AUTH_MODE=cloudflare_access pnpm build:report-widgets && pnpm vite build --mode selfhost (dry-run)"
else
  # Pin AUTH_MODE so a developer .env.local (local_noauth) never leaks into
  # the bundles; process env wins over .env files in Vite.
  AUTH_MODE=cloudflare_access pnpm build:report-widgets \
    && AUTH_MODE=cloudflare_access pnpm vite build --mode selfhost || stop "build failed."
fi

# ---------------------------------------------------------------- 5. Access
read_zone || true
# app.seo.uno goes FIRST: Access treats the first destination as primary.
# workers.dev stays listed only as defense in depth (it is disabled, 1042),
# and eager_redirect_cookie_setting=false below keeps it from ever being a
# post-login redirect target (that chain caused the post-PIN 404).
HOSTS=()
if [[ "$ZONE_STATUS" == "active" ]]; then HOSTS+=("$CUSTOM_HOST"); fi
HOSTS+=("$WORKERS_HOST")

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
APP_ID="$(jq -r --arg h "$WORKERS_HOST" --arg c "$CUSTOM_HOST" --arg n "$ACCESS_APP_NAME" \
  '[.result[]? | select(.name == $n or .domain == $h or .domain == $c or ((.destinations // []) | map(.uri) | (index($h) or index($c)))) | .id] | .[0] // empty' <<<"$body")"
# Primary domain = app.seo.uno when the zone is active (the only way in),
# else the workers.dev hostname. allowed_idps is an array of IdP UUID strings.
PRIMARY_HOST="$WORKERS_HOST"
if [[ " ${HOSTS[*]} " == *" $CUSTOM_HOST "* ]]; then PRIMARY_HOST="$CUSTOM_HOST"; fi
app_payload() {
  jq -nc --arg name "$ACCESS_APP_NAME" --arg domain "$PRIMARY_HOST" \
    --argjson dest "$destinations_json" --arg policy "$POLICY_ID" --arg idp "$OTP_ID" \
    '{type:"self_hosted", name:$name, domain:$domain, destinations:$dest,
      session_duration:"24h",
      policies: (if $policy == "" then [] else [{id:$policy, precedence:1}] end),
      allowed_idps: (if $idp == "" then [] else [$idp] end),
      auto_redirect_to_identity: true,
      eager_redirect_cookie_setting: false,
      app_launcher_visible: false}'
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
  if [[ -n "$auth_domain" ]]; then
    if [[ "$auth_domain" == https://* ]]; then
      TEAM_DOMAIN="$auth_domain"
    else
      TEAM_DOMAIN="https://${auth_domain}"
    fi
    log "Access: team domain read"
  else
    log "Access: organization payload had no auth_domain"
  fi
else
  log "Access: organization read failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
fi

ACCESS_READY=0
if [[ -n "$APP_ID" && -n "$POLICY_AUD" && -n "$TEAM_DOMAIN" ]]; then ACCESS_READY=1; fi

# ---------------------------------------------------------------- 6. Access vars (plain, not secrets)
# The audit Worker does not read TEAM_DOMAIN or POLICY_AUD; only the app config is updated.
ACCESS_COVERS_CUSTOM=0
if [[ " ${HOSTS[*]} " == *" $CUSTOM_HOST "* ]]; then
  ACCESS_COVERS_CUSTOM=1
fi

write_access_vars() {
  upsert_wrangler_var "$APP_CONFIG" TEAM_DOMAIN "$TEAM_DOMAIN"
  upsert_wrangler_var "$APP_CONFIG" POLICY_AUD "$POLICY_AUD"
  log "vars: wrote TEAM_DOMAIN and POLICY_AUD into $APP_CONFIG (values not printed here; they are plain vars in that file)."
}

if [[ $DRY_RUN -eq 1 ]]; then
  if [[ $ACCESS_READY -eq 1 ]]; then
    log "vars: would write TEAM_DOMAIN and POLICY_AUD into $APP_CONFIG vars (dry-run; not writing)."
  else
    log "vars: would write TEAM_DOMAIN and POLICY_AUD into $APP_CONFIG once Access is ready (Access ready = 0)."
  fi
elif [[ $ACCESS_READY -ne 1 ]]; then
  stop "Access app, AUD tag or team domain incomplete; not writing vars, not deploying, leaving workers.dev off."
else
  write_access_vars
fi

# ---------------------------------------------------------------- 7. deploy
# Both configs have "workers_dev": false, so a deploy does not open workers.dev.
if [[ $DRY_RUN -eq 1 ]]; then
  log "deploy: would deploy $AUDIT_WORKER then $APP_WORKER with workers_dev=false (dry-run)."
elif [[ $SKIP_DEPLOY -eq 1 ]]; then
  log "deploy: skipped (--skip-deploy). vars are in $APP_CONFIG; deploy later to go live."
else
  pnpm exec wrangler deploy -c "$AUDIT_CONFIG" || stop "audit worker deploy failed."
  pnpm exec wrangler deploy -c "$APP_CONFIG" || stop "app worker deploy failed."
  log "deploy: deployed $AUDIT_WORKER and $APP_WORKER (workers_dev=false) with Access vars."
fi

# ---------------------------------------------------------------- 8. BETTER_AUTH_SECRET
# wrangler secret put deploys a new version. Run it AFTER the main deploy and
# BEFORE enabling workers.dev, so the route stays off until Access is verified.
# Never print, store or commit the value. Leave Google and KWE keys unset.
secret_names() {
  local body
  body="$(cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$APP_WORKER/secrets")"
  if ! cf_ok "$body"; then
    log "secrets: list failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
    return 1
  fi
  jq -r '[.result[]?.name] | join(" ")' <<<"$body"
}

HAS_BETTER_AUTH=0
if SECRET_NAMES="$(secret_names)"; then
  if [[ " $SECRET_NAMES " == *" BETTER_AUTH_SECRET "* ]]; then
    HAS_BETTER_AUTH=1
    log "secrets: $APP_WORKER already has BETTER_AUTH_SECRET; leaving it in place."
  else
    log "secrets: $APP_WORKER has no BETTER_AUTH_SECRET."
  fi
fi

if [[ $HAS_BETTER_AUTH -eq 1 ]]; then
  :
elif [[ $DRY_RUN -eq 1 ]]; then
  log "secrets: would generate a 48-character BETTER_AUTH_SECRET and pipe it to wrangler secret put (dry-run; not generating)."
elif [[ $SKIP_DEPLOY -eq 1 ]]; then
  log "secrets: skipped BETTER_AUTH_SECRET (--skip-deploy; wrangler secret put would deploy)."
elif [[ $ACCESS_READY -ne 1 ]]; then
  log "secrets: not setting BETTER_AUTH_SECRET because Access is not ready."
else
  # openssl rand -hex 24 is 48 hex characters. Stdin only; not stored.
  if ! openssl rand -hex 24 | pnpm exec wrangler secret put BETTER_AUTH_SECRET -c "$APP_CONFIG"; then
    stop "setting BETTER_AUTH_SECRET failed."
  fi
  log "secrets: BETTER_AUTH_SECRET set on $APP_WORKER (value not printed, stored or committed)."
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

# ---------------------------------------------------------------- 9-10. workers.dev stays off
# Never enable workers.dev. If it is on, turn it off. Then record the curl result
# (expected 404 while off). This does not stop the custom-domain step.
if [[ $DRY_RUN -eq 1 ]]; then
  log "route: dry-run. workers.dev will NOT be enabled (no-workers-dev=$NO_WORKERS_DEV, default)."
else
  state="$(route_state)"
  if jq -e '.enabled == true or .previews_enabled == true' >/dev/null 2>&1 <<<"$state"; then
    set_route false
    log "route: workers.dev was enabled; turned it off. now: $(route_state)"
  else
    log "route: workers.dev already off: $state"
  fi
fi
for p in / /api/health; do verify_access_redirect "https://$WORKERS_HOST$p" || true; done
audit_route="$(cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$AUDIT_WORKER/subdomain" | jq -c '.result')"
if [[ $DRY_RUN -eq 0 ]] && jq -e '.enabled == true or .previews_enabled == true' >/dev/null 2>&1 <<<"$audit_route"; then
  body="$(cf POST "/accounts/$ACCOUNT_ID/workers/scripts/$AUDIT_WORKER/subdomain"     "{\"enabled\":false,\"previews_enabled\":false}")"
  require_ok "audit workers.dev route off" "$body"
  audit_route="$(cf GET "/accounts/$ACCOUNT_ID/workers/scripts/$AUDIT_WORKER/subdomain" | jq -c '.result')"
  log "route: $AUDIT_WORKER workers.dev was enabled; turned it off."
fi
log "route: $AUDIT_WORKER workers.dev state: $audit_route"

# ---------------------------------------------------------------- 11. custom domain
detach_custom_domain() {
  local body id
  body="$(cf GET "/accounts/$ACCOUNT_ID/workers/domains?hostname=$CUSTOM_HOST")"
  if ! cf_ok "$body"; then
    log "custom domain: detach lookup failed (HTTP $(CF_HTTP)): $(cf_errors "$body")"
    return 1
  fi
  id="$(jq -r --arg s "$APP_WORKER" --arg h "$CUSTOM_HOST" \
    '[.result[]? | select(.service == $s and (.hostname == $h or .hostname == ("https://"+$h))) | .id] | .[0] // empty' <<<"$body")"
  if [[ -z "$id" ]]; then
    log "custom domain: no $CUSTOM_HOST attachment to detach"
    return 0
  fi
  body="$(cf DELETE "/accounts/$ACCOUNT_ID/workers/domains/$id")"
  require_ok "custom domain detach" "$body"
  log "custom domain: detached $CUSTOM_HOST"
}

if [[ $ATTACH_CUSTOM_DOMAIN -eq 1 ]]; then
  # Fresh read-only check immediately before attach, as required.
  log "custom domain: re-checking zone $ZONE_ID before attach..."
  read_zone || true
  if [[ "$ZONE_STATUS" != "active" ]]; then
    log "custom domain: zone not active ($ZONE_STATUS); not attaching $CUSTOM_HOST."
  elif [[ $DRY_RUN -eq 1 ]]; then
    log "custom domain: would attach $CUSTOM_HOST to $APP_WORKER if the Access app covers it (Access covers custom host = $ACCESS_COVERS_CUSTOM) (dry-run)."
  elif [[ $ACCESS_READY -ne 1 ]]; then
    stop "custom domain: Access app not confirmed; not attaching $CUSTOM_HOST."
  elif [[ $ACCESS_COVERS_CUSTOM -ne 1 ]]; then
    stop "custom domain: Access app does not cover $CUSTOM_HOST; not attaching."
  else
    body="$(cf GET "/accounts/$ACCOUNT_ID/workers/domains?hostname=$CUSTOM_HOST")"
    if cf_ok "$body" && jq -e --arg s "$APP_WORKER" --arg h "$CUSTOM_HOST" \
      '[.result[]? | select(.service == $s and (.hostname == $h))] | length > 0' >/dev/null <<<"$body"; then
      log "custom domain: $CUSTOM_HOST already attached to $APP_WORKER"
    else
      # The only allowed DNS change is the record this Workers custom-domain
      # attach creates automatically. No other DNS or nameserver edits.
      body="$(cf PUT "/accounts/$ACCOUNT_ID/workers/domains" \
        "{\"hostname\":\"$CUSTOM_HOST\",\"service\":\"$APP_WORKER\",\"zone_id\":\"$ZONE_ID\",\"environment\":\"production\"}")"
      require_ok "custom domain attach" "$body"
      log "custom domain: attached $CUSTOM_HOST (automatic DNS record only)."
    fi
    sleep 30
    ok=1
    for p in / /api/health; do
      verify_access_redirect "https://$CUSTOM_HOST$p" || ok=0
    done
    if [[ $ok -ne 1 ]]; then
      detach_custom_domain || log "custom domain: detach after failed verify also failed; review in the dashboard."
      stop "custom domain $CUSTOM_HOST did not redirect to Access; detached (or detach failed — see above)."
    fi
    log "custom domain: Access redirect verified on $CUSTOM_HOST."
  fi
else
  log "custom domain: skipped (pass --attach-custom-domain)."
fi

log "done."
