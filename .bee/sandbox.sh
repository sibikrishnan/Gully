# Coder Bee runs this once when a sandbox starts, from the project folder.
# A local Postgres (trust auth, superuser "postgres") is already listening on localhost:5432.
set -e

# Safe to run again after a sandbox restart.
query() { psql -h localhost -U postgres -tAc "$1"; }
[ "$(query "SELECT 1 FROM pg_roles WHERE rolname = 'gully_user'")" = 1 ] ||
  query "CREATE ROLE gully_user LOGIN SUPERUSER PASSWORD 'gully_password'"
for db in gully_dev gully_test; do
  [ "$(query "SELECT 1 FROM pg_database WHERE datname = '$db'")" = 1 ] || createdb -h localhost -U postgres -O gully_user "$db"
done

# Packages go one folder above the project. That folder is the sandbox's own disk, not the folder shared with the
# Mac (installs there have come out with damaged files). Node, npm and npx search parent folders, so the project
# and every builder's worktree under it find the same packages, and nothing needs copying.
packages=$(dirname "$PWD")
cp services/backend/package.json services/backend/package-lock.json "$packages"/
cd "$packages"
npm ci --no-audit --no-fund
rm package.json package-lock.json  # or npm run from the project root would find them
