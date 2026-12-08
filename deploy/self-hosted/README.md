# ComClass self-hosted Mac Mini runbook

## Demo topology

- Public origin: `https://comclass.goluck.uk`
- Edge: existing Cloudflare Tunnel on Mac Mini
- Origin: ComClass Caddy on `127.0.0.1:8080`
- Compose project: `comclass`

The deployment is intentionally HTTP-only behind Caddy because Cloudflare Tunnel terminates public TLS. Caddy must not try to issue public certificates for the tunnel-only origin.

## Required env

Create `deploy/self-hosted/.env` on the host and keep it `chmod 600`:

```bash
COMPOSE_PROJECT_NAME=comclass
DOMAIN=:80
CADDY_HTTP_PORT=127.0.0.1:8080
CADDY_HTTPS_PORT=127.0.0.1:8443
POSTGRES_DB=comclass
POSTGRES_ADMIN_USER=comclass_admin
POSTGRES_ADMIN_PASSWORD=<openssl rand -hex 32>
APP_DB_PASSWORD=<openssl rand -hex 32>
JWT_SECRET=<openssl rand -hex 32>
GARAGE_RPC_SECRET=<openssl rand -hex 32>
GARAGE_ADMIN_TOKEN=<openssl rand -hex 32>
GARAGE_METRICS_TOKEN=<openssl rand -hex 32>
S3_BUCKET=comclass
S3_ACCESS_KEY_ID=<random>
S3_SECRET_ACCESS_KEY=<openssl rand -hex 32>
CORS_ORIGIN=https://comclass.goluck.uk
ALLOW_REGISTRATION=false
```

## Start or update

Run from the repo root:

```bash
export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd ~/workspace/comclass

docker compose \
  --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml \
  up -d --build
```

For a release update, first check out the intended commit, then run the same command.

## Verification

```bash
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS https://comclass.goluck.uk/healthz

docker compose --env-file deploy/self-hosted/.env -f deploy/self-hosted/docker-compose.yml ps
```

A public browser smoke should register a teacher, create a lesson, pair a projector, join two students, lock/unlock the screen, and submit quiz answers through `https://comclass.goluck.uk`.

## Performance scope

Run `tests/load/m1-room-120.js` against the local origin or an SSH tunnel to the host. A public Cloudflare path can exceed the 300ms p95 gate because of Internet and edge latency; public URL checks are for functional smoke, not the M1 latency gate.

## Backup

Manual backup:

```bash
./deploy/self-hosted/scripts/backup.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups
```

The backup includes PostgreSQL `pg_dump` and Garage `data/` plus `meta/`. The Garage image has no shell or tar, so the script copies those directories to a temporary host directory before archiving.

The Mac Mini demo host runs a daily launchd backup at 04:45:

```bash
launchctl print gui/501/com.goluck.comclass-backup
```

Logs:

```bash
tail -f ~/Library/Logs/comclass-backup.log
tail -f ~/Library/Logs/comclass-backup.err.log
```

## Demo reset

The demo host should set `ALLOW_REGISTRATION=false` after seeding and expose only the prepared demo account.

Destructive reset and reseed:

```bash
CONFIRM_RESET=comclass-demo \
  ./deploy/self-hosted/scripts/reset-demo.sh
```

Demo teacher login after reset:

```text
demo@comclass.goluck.uk / Demo1234!
```

## Restore

Restore is destructive and replaces the current database and Garage metadata/data.

```bash
./deploy/self-hosted/scripts/restore.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups \
  postgres-YYYYMMDDTHHMMSSZ.dump \
  garage-YYYYMMDDTHHMMSSZ.tar.gz
```

## Rollback

```bash
git checkout <previous-release-sha>

docker compose \
  --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml \
  up -d --build
```

Do not run `docker compose down -v` unless the goal is to destroy local demo data.
