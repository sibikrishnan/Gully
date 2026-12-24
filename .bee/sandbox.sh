# Coder Bee runs this once when a sandbox starts, from the project folder.
# A local Postgres (trust auth, superuser "postgres") is already listening on localhost:5432.
set -e
psql -h localhost -U postgres -qc "CREATE ROLE gully_user LOGIN SUPERUSER PASSWORD 'gully_password'"
createdb -h localhost -U postgres -O gully_user gully_dev
createdb -h localhost -U postgres -O gully_user gully_test
# The run's two sandboxes share this folder, so only one installs at a time.
flock .git/bee-setup.lock sh -c 'cd services/backend
  cmp -s package-lock.json node_modules/.bee-lock || { npm ci --no-audit --no-fund && cp package-lock.json node_modules/.bee-lock; }'
