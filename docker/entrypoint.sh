#!/bin/sh
set -eu

echo "[entrypoint] applying migrations"
/app/bin/migrate

echo "[entrypoint] starting api"
exec /app/bin/api
