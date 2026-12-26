#!/bin/sh
# One command: the backend running with test users, ready to be used. From the project folder: sh .bee/start.sh
# Run .bee/sandbox.sh first if it has not run here. Safe to run again: it restarts the server on a freshly seeded database.
set -e
cd services/backend
port=${PORT:-3000}
pidfile=/tmp/gully-server-$port.pid
log=/tmp/gully-server-$port.log
[ -f "$pidfile" ] && kill -- "-$(cat "$pidfile")" 2>/dev/null && sleep 1
if curl -sf "http://localhost:$port/health" >/dev/null 2>&1; then
  echo "Port $port already has a server this script did not start. Stop it, or set PORT." >&2; exit 1
fi

export NODE_ENV=development PORT="$port" JWT_SECRET=local-dev-secret JWT_REFRESH_SECRET=local-dev-refresh-secret
npx knex migrate:latest --knexfile knexfile.ts >/dev/null
npx knex seed:run --knexfile knexfile.ts >/dev/null
setsid npx ts-node --transpile-only src/server.ts >"$log" 2>&1 &
echo $! >"$pidfile"

for _ in $(seq 60); do
  if curl -sf "http://localhost:$port/health" >/dev/null 2>&1; then
    echo "Gully is up: http://localhost:$port (log: $log)"
    echo "Log in with POST /api/auth/login, password Password123!, as one of:"
    psql -h localhost -U postgres -d "${DB_NAME:-gully_dev}" -tAc "SELECT '  ' || email FROM users ORDER BY id LIMIT 5"
    exit 0
  fi
  sleep 1
done
echo "The server did not start:" >&2; tail -30 "$log" >&2; exit 1
