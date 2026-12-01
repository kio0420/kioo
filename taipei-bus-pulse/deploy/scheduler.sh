#!/bin/sh
# Minimal daily scheduler for docker compose (no cron daemon needed).
# Runs at Asia/Taipei wall-clock time:
#   03:00 tbp sync-static | 04:00 tbp compact --prune | 05:00 tbp derive
set -u

log() { echo "$(date '+%F %T') scheduler: $*"; }

run() {
    log "running: tbp $*"
    if tbp "$@"; then log "done: tbp $*"; else log "FAILED (exit $?): tbp $*"; fi
}

log "started (TZ=${TZ:-unset}); 03:00 sync-static, 04:00 compact --prune, 05:00 derive"

# Route/stop data is needed by the API and by derive: fetch it once if missing.
if [ -z "$(ls "${TBP_DATA_DIR:-data}/lake/static/routes" 2>/dev/null)" ]; then
    run sync-static
fi

last=""
while true; do
    stamp=$(date '+%F %H:%M')
    if [ "$stamp" != "$last" ]; then
        case "${stamp#* }" in
            03:00) last=$stamp; run sync-static ;;
            04:00) last=$stamp; run compact --prune ;;
            05:00) last=$stamp; run derive ;;
        esac
    fi
    sleep 20
done
