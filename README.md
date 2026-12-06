# TST Kentucky Voting

A prototype for membership applications, invitations, check-ins, and member
voting. It is not ready for public elections; see [Before production](#before-production).

## Stack

- **Frontend:** Vue 3, Vite, Leaflet
- **Backend:** Node.js, Fastify, SQLite

## Run locally

Use Node.js 20 or later. In Git Bash, open two terminals:

```bash
# Terminal 1: backend
cd backend
cp .env.example .env
# Edit .env and set SESSION_SECRET and ADMIN_STUB_KEY for local testing.
npm install
npm run dev
```

```bash
# Terminal 2: frontend
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. If `GMAIL_USER` / `GMAIL_APP_PASSWORD` are
unset, test emails and login links are printed in the backend terminal.

## Fly.io

The root [Dockerfile](./Dockerfile) and [fly.toml](./fly.toml) prepare one
Fly app, `tstky-voting`, to serve both the frontend and API at
<https://tstky-voting.fly.dev>. Local Vite development uses the backend on
port 8787.

SQLite and reference documents use the `tstky_data` volume mounted at
`/data`. Keep the app to one Machine because each Machine would have its own
SQLite file. Deploy with:

```bash
fly deploy --ha=false
```

The current config uses a 256 MB Machine that stops when idle to reduce
costs; the first request after idle may take a few seconds. Deployment and
volume creation have **not** been run. Store runtime secrets with Fly, not
in this repository.

## Current features

- Membership applications, admin approval, and email invitations
- Passwordless member login and opt-in check-ins
- Single-choice and ranked-choice voting APIs
- Anonymous ballot tokens, editable votes, and receipt verification
- Public recount ledger after a poll closes
- Admin report for missed required votes

## Before production

- **Admin security:** replace the shared `ADMIN_STUB_KEY` passcode with real
  admin authentication, such as WebAuthn.
- **Email:** set `GMAIL_USER` / `GMAIL_APP_PASSWORD` (see `.env.example`) to
  send via Gmail SMTP. Without them, magic links are written to server logs.
  Gmail is a bridge solution — worth moving to a dedicated provider (e.g.
  Resend, once there's a domain to verify) if volume grows.
- **Request security:** add CSRF protection and review current dependency
  advisories before exposing the app publicly.
- **Data safety:** the single SQLite volume is not replicated. Set up and
  test backups before relying on it for elections.
- **Voting UI:** the backend supports ranked and editable ballots, but the
  current voting page does not yet expose all of those features.
- **Other unfinished work:** missed-vote follow-up is manual, and check-in
  regions are stored but not used for grouping.
