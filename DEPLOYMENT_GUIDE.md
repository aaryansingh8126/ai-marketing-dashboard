# Deployment guide

## Permanent address in one command

You need a Linux server with Docker (4 GB of memory is a sensible start) and a domain whose DNS A record points to it, with ports 80 and 443 open. On the server:

```bash
git clone https://github.com/aaryansingh8126/ai-marketing-dashboard.git
```

```bash
bash ai-marketing-dashboard/scripts/setup-server.sh app.example.com
```

It creates the keys, starts everything and gets the https certificate by itself. Run it again after `git pull` to update. **Create your own account straight away:** anyone who knows the address can also sign up, for a separate organization of their own.


## Docker with your own https proxy

1. Copy `.env.example` to `.env`. Set `APP_URL` to your https address, and set `ENCRYPTION_KEY`, `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`.
2. Start everything. Migrations run first, on their own.

```bash
docker compose up -d --build
```

3. Put a reverse proxy with https in front of `127.0.0.1:3000` (Caddy, Nginx or your cloud's load balancer). It must replace, not pass on, any `X-Forwarded-For` header sent by the visitor, or append the real address last. Sign-in limits use the last value.
4. Check it. A healthy answer is `{"ok":true,...}`.

```bash
curl https://your-address/api/health
```

## Managed database and Redis

Point `DATABASE_URL` and `REDIS_URL` at them. The database role must be a normal role: **not** a superuser and without `BYPASSRLS`, or organizations are no longer separated. The migration prints a warning when the role is wrong. Redis must use the `noeviction` policy, or queued jobs can disappear.

Build the two images with the targets `web` and `worker`, and run the migration once per release before starting them.

## Update

Take a backup, then run `docker compose up -d --build` again. Migrations are forward only.

## Backups

The `backup` service saves `backups/amcc-DATE.dump` once a day. It never deletes old files, so set your own clean-up and copy the files to another machine. Keep `ENCRYPTION_KEY` somewhere else: the dump is useless for connections without it.

Restore into an empty database:

```bash
docker compose exec -T postgres pg_restore -U postgres -d amcc --clean --if-exists < backups/amcc-2026-12-31.dump
```

Uploaded images and videos are in the database, so every daily dump holds a full copy of them. Watch the disk, or lower `CREATIVE_STORAGE_GB`.

Practise a restore before you depend on it.

## Growing

- More imports at once: `docker compose up -d --scale worker=3`. Jobs are shared, and one account is never imported twice at the same time.
- More visitors: run several `web` containers behind the load balancer. Sessions are in the database.
- Many brands: `daily_ad_metrics` and `orders` grow fastest. Partition them by month when they pass roughly 50 million rows.

## Logs and monitoring

Both processes write JSON lines. Errors shown to users carry a reference that appears in the log. Watch `/api/health`, failed jobs in the worker log, and integrations in status `reauth_required`.

## Plans and prices

No payment provider is connected. The server operator sets limits and prices under Settings, Plan (see [docs/OPERATIONS.md](docs/OPERATIONS.md)). To move an organization to `starter`, `growth`, `agency` or `enterprise`:

```bash
docker compose exec postgres psql -U postgres -d amcc -c "update organizations set plan='growth' where name='Your organization'"
```

A payment provider only has to write `organizations.plan` and `organizations.billing_status`.
