# AeroGuard

AI drone flood rescue, built for Smart India Hackathon problem SIH1416.

A scout drone's camera feeds an AI model that finds people stranded in flood water. A human confirms
each person. A courier drone then flies the right kit to their GPS position.

**What is real and what is simulated:** the AI detection, the server, the sign-in, the approval steps
and the route planning are real. The two drones and the kit drops are simulated, and the demo
video is AI-generated (a real rescue video can be chosen on the AI detection page). Detection accuracy on real disaster footage has not been measured. See
[docs/SIH_LIMITATIONS.md](docs/SIH_LIMITATIONS.md).

## Run it on your computer

You need Node.js 22 or newer and Google Chrome.

```sh
npm install
cp .env.example .env    # only the first time; keep an existing .env
npm run dev:server      # terminal 1: the API, on port 4000
npm run dev             # terminal 2: the website; open the address it prints
```

`CLIENT_URL` in `.env` must be the address the website prints (for example `http://localhost:5173`).

Demo mode needs no database. Press **Start guided demo** on the home page to watch a whole rescue, or
sign in with a demo account. They all use the password `AegisDemo!2026`:

| Account                 | Can do                                            |
| ----------------------- | ------------------------------------------------- |
| `observer@aegis.local`  | Look at everything                                |
| `operator@aegis.local`  | Confirm people, plan missions, request deliveries |
| `commander@aegis.local` | All of that, plus approve and dispatch deliveries |
| `admin@aegis.local`     | Manage user accounts                              |

## Pages

| Page            | What it is for                                                       |
| --------------- | -------------------------------------------------------------------- |
| Home            | What AeroGuard does, and the guided demo                             |
| Dashboard       | Map, people who need help, both drones and the scout's camera        |
| Drones          | Each drone in detail: camera, battery, kit bay, route and deliveries |
| AI detection    | Scan video, a photo or a live camera for people, then confirm them   |
| Rescue board    | Every rescue by stage, with approval and dispatch                    |
| Map & missions  | 3D flight view and the mission planner                               |
| History         | The record of finished rescues                                       |
| Analytics       | Rescue times, AI confidence and needs                                |
| Responder phone | Phone screen that guides a ground team to a person                   |
| Settings        | Display, alerts and connection options                               |
| Admin           | User accounts, roles and the audit log (administrators only)         |

The presenter's script for judges is in [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md).

## Put it online

One process serves the website, the API and live updates on one port:

```sh
npm ci --include=dev
npm run build
npm start
```

Use a host that keeps one Node.js process running, such as Render, Railway or a virtual server. Set
these variables on the host **before building**:

| Variable         | Value                                                        |
| ---------------- | ------------------------------------------------------------ |
| `JWT_SECRET`     | A new random value: `openssl rand -hex 32`                   |
| `CLIENT_URL`     | The public address, such as `https://aeroguard.example`      |
| `DATA_MODE`      | `demo`                                                       |
| `VITE_DATA_MODE` | `demo` (always the same as `DATA_MODE`)                      |
| `TRUST_PROXY`    | `1` on most hosts; `0` if visitors reach the server directly |
| `PORT`           | Most hosts set this themselves                               |

Do not set `VITE_API_BASE_URL` or `VITE_SOCKET_URL`: the site then uses its own address. The live
camera and phone location only work over `https`. The server refuses to start in production with a
sample secret. `/health/ready` tells the host whether the server is ready.

Good to know before sharing a demo link:

- Demo accounts and their password are public, so never put real personal data in demo mode. Anyone can also
  use the administrator account, so do not configure an email provider there.
- All visitors share one scenario, and it is kept in memory: a restart resets it.
- Run a single instance. Serverless hosting such as Vercel can show the site, but the scenario may
  reset between requests and live updates do not work there.

## Use MySQL instead of demo data

1. Create a database and a user, and put `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`
   in `.env`.
2. Run `npm run db:migrate`, then `npm run db:seed` for sample data.
3. Set `DATA_MODE`, `DRONE_PROVIDER` and `VITE_DATA_MODE` to `simulator`, and `SIMULATOR_DEVICE_SECRET`
   to a random value of at least 24 characters. Restart both servers.

To keep the demo scenario but use real accounts and sign-up, leave `DATA_MODE=demo` and set only
`ACCOUNT_STORE=mysql`. New people confirm their email and then an administrator approves them; sending
that email needs a provider: see [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md). `live` mode is reserved for a real drone
and refuses to pretend that one is connected.

## Satellite map (optional)

Put a free [MapTiler](https://cloud.maptiler.com/account/keys/) key in `.env` as `VITE_MAPTILER_KEY` and
restart (or rebuild). Without a key, or offline, the map uses the bundled street map.

## Tests

| Command                                         | Checks                                                     |
| ----------------------------------------------- | ---------------------------------------------------------- |
| `npm test`                                      | Rules, permissions and calculations                        |
| `npm run typecheck && npm run typecheck:server` | Types                                                      |
| `npm run lint`                                  | Code style                                                 |
| `npm run test:e2e`                              | Main pages in a browser                                    |
| `npm run test:mysql`                            | Database behaviour (needs MySQL)                           |
| `npm run test:acceptance`                       | A full rescue in simulator mode, three times (needs MySQL) |
| `npm run build && npm run test:launch`          | Every page and the guided demo on the production build     |

Stop `npm run dev` before the browser tests: only one development server can run at a time.

## Where things are

- `src/` website (React, TanStack Start, Tailwind) · `server/` API (Express, Socket.IO, MySQL)
- `public/models/` the bundled YOLOv10n model, which runs in the visitor's browser
- `docs/` guides, security notes and the August 2026 audit records
