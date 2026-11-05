#!/bin/bash
# تشغيل نظام تريم للزجاج
cd "$(dirname "$0")"
if [ ! -d web/dist ]; then (cd web && npm install && npm run build); fi
[ -f data/tareem.db ] || python3 server/seed.py
PORT=${PORT:-5060} exec python3 server/app.py
