# ServerPulse Dashboard

Backend foundation for the ServerPulse infrastructure monitoring dashboard.

## Stack

- Next.js App Router + TypeScript
- Supabase PostgreSQL
- `@supabase/supabase-js` (server-side secret key only)

## Repository layout

```text
serverpulse-dashboard/
├── src/
│   ├── app/
│   │   ├── api/status/route.ts
│   │   ├── layout.tsx
│   │   └── page.tsx
│   └── lib/supabase/admin.ts
├── supabase/
│   └── migrations/202612190001_initial_schema.sql
├── .env.example
├── package.json
└── README.md
```

## 1. Supabase setup

1. Create a Supabase project.
2. Open **SQL Editor**.
3. Run `supabase/migrations/202612190001_initial_schema.sql`.
4. Replace the example RFC1918 addresses in the seed section with the real management IPs before enabling a monitoring worker.
5. Verify that `servers`, `ping_logs`, and the `server_status_latest` view exist.

The migration enables RLS on both tables and intentionally creates no `anon` or `authenticated` policies. Direct client access is denied. The server-side Supabase secret key is used by the API route and must never be sent to a browser.

## 2. Environment variables

Copy `.env.example` to `.env.local`, then fill in:

- `SUPABASE_URL`: Project URL from Supabase.
- `SUPABASE_SECRET_KEY`: Supabase secret key (`sb_secret_...`). Keep server-only.
- `SERVERPULSE_API_TOKEN`: a long random bearer token. Generate using `openssl rand -hex 32`.

Do not commit `.env.local` and do not prefix these secrets with `NEXT_PUBLIC_`.

## 3. Run locally

```bash
npm install
npm run dev
```

The API route is `GET http://localhost:3000/api/status`.

```bash
curl --fail-with-body \
  -H "Authorization: Bearer $SERVERPULSE_API_TOKEN" \
  http://localhost:3000/api/status
```

The route returns `summary` and one normalized status row per server. A server without any ping log returns `UNKNOWN`; it is not treated as Online. `generated_at` is the API response timestamp, while `last_checked_at` is the most recent actual probe timestamp.

## 4. Example response

```json
{
  "ok": true,
  "generated_at": "2026-12-19T04:00:00.000Z",
  "summary": {
    "overall_status": "DEGRADED",
    "total_servers": 4,
    "monitored_servers": 4,
    "online": 3,
    "offline": 1,
    "unknown": 0
  },
  "servers": []
}
```

## Security notes

- `SERVERPULSE_API_TOKEN` protects this machine-to-machine API route. Store it only on trusted server-side callers.
- A browser application must not embed this token. For browser access, add Supabase Auth session verification or call a server component/BFF that enforces user authorization.
- Never run ICMP probes from the browser. A separate worker/agent should probe approved targets and insert rows into `ping_logs` using a server-side credential.
- The Supabase secret key bypasses RLS. Keep its usage inside server-only code and monitoring workers.
- Avoid hard-deleting servers; the FK intentionally uses `ON DELETE RESTRICT` so monitoring history is preserved.
- Consider data retention/partitioning once `ping_logs` grows substantially.

## Initial commit plan

1. `chore: initialize Next.js App Router project`
2. `feat(db): add Supabase monitoring schema and latest-status view`
3. `feat(api): add protected server status endpoint`

## Next implementation steps

1. Add a dedicated monitoring worker for ICMP probes.
2. Insert one `ping_logs` record per probe result (UP/DOWN, latency, packet loss, timestamp).
3. Add Supabase Auth or an authenticated BFF before exposing infrastructure IPs/status to browser sessions.
4. Connect the existing dashboard UI to the normalized `/api/status` response.
