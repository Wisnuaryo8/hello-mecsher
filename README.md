# Hello MecSher

> **Competition prototype, not a United Tractors product.** I made Hello MecSher during my internship at United Tractors for UT Digital Hackathon 2024, an internal United Tractors competition. It is not an official United Tractors or Komatsu application or service. The United Tractors name and logos belong to PT United Tractors Tbk, and Komatsu is a trademark of Komatsu Ltd. The other prototype from the same internship is [UT ACE](https://github.com/Wisnuaryo8/tennovators) (Innoventure 2024).

Prototype web app for remote-first breakdown support on Komatsu heavy equipment covered by Garansi Plus. A client mechanic reports a broken unit, a certified specialist takes the case over chat and video call, and a coordinator dispatches a team to site only when the problem cannot be fixed remotely.

The requirements come from the design requirement document in [`docs/DRD-Platform-Mekanik-Multi-Site.md`](docs/DRD-Platform-Mekanik-Multi-Site.md) (Indonesian). The UI is in Indonesian and uses the document's terms (P1 to P4, RFU, dispatch, berita acara).

## What is in the prototype

Three interfaces share one case workspace whose actions are driven by server-side permissions:

| Interface | Who | Main screens |
|---|---|---|
| Portal Klien | client mechanic, partner mechanic, client PIC | 6-step report wizard with QR scan, case list, case workspace (chat, video call, guided steps, safety checklist, RFU), unit list with Garansi Plus status, fleet dashboard, mechanic accounts, knowledge base |
| Portal Mekanik | specialist, senior mechanic, technical lead | availability status, live case offers with SLA countdown, case workspace, field mode (readiness, check-in, JSA/PTW/LOTO, photos, additional work, test run), knowledge base drafts and review, competencies |
| Dashboard Admin | coordinator, site manager, technical lead, super admin | live case board, specialists and on-call roster with coverage gaps, dispatch scheduling, approval inbox (maker-checker), master data, units with QR stickers and CSV import, mechanics and competencies, users and roles, must-onsite list and safety checklist, reports, audit log, settings, demo mode |

Business rules that the API enforces:

- Priority from unit status and criticality (STOP on a criticality A unit is P1), with parallel offers for P1.
- SLA timers per priority, business-hours or 24/7 calendars per service site, and escalation to the coordinator queue.
- Physical guided steps are locked until the client confirms the safety checklist; must-onsite items stop remote guidance.
- Expired certificates are excluded from matching.
- Dispatch needs Site Manager approval for teams above the threshold, cross-site specialists, or zone C; P1 can depart first and be approved afterwards.
- A knowledge base author cannot publish their own article.
- Data outside a user's scope returns 404.

## Stack

- `packages/domain`: TypeScript enums, labels, business rules, and Zod schemas shared by web and API.
- `apps/api`: NestJS 11, Prisma 6 on PostgreSQL, Socket.IO for realtime events and WebRTC signalling, a polling SLA worker, RFC 9457 error bodies, httpOnly cookie sessions. OpenAPI at `/api/docs`.
- `apps/web`: Next.js 16 (App Router), TypeScript, CSS Modules, TanStack Query, socket.io-client, `@zxing/browser` for QR scanning. The browser only talks to the web origin; `/api/v1` and `/socket.io` are rewritten to the API so the session cookie stays first-party.

## Running locally

Requires Node.js 20 or newer. No Docker or system PostgreSQL is needed: the API ships an embedded PostgreSQL that stores its data in `apps/api/.pgdata`.

```bash
npm install
npm run setup      # builds the domain package, creates apps/api/.env, the database, and demo data
npm run db         # starts PostgreSQL on port 54329; keep this terminal open
npm run dev:api    # API on http://localhost:4000/api/v1
npm run dev:web    # web on http://localhost:3200
```

Open http://localhost:3200/login and use the demo account buttons under the sign-in form. Every name, company, and unit in the demo data is fictional.

With Docker available, `infra/docker-compose.yml` runs PostgreSQL instead of `npm run db` (see the comment at the top of the file).

Camera access for QR scanning and video calls needs a secure context: `localhost` works, a LAN address needs HTTPS. `DEV_ORIGINS` in the web environment lists extra dev origins (default `192.168.*.*`).

### Demo mode

`DEMO_MODE=true` in `apps/api/.env` enables the Mode Demo page for the super admin: reset all data to the seed, speed up SLA timers by up to 60x, and read the simulated email outbox (invitations, P1 escalations, access confirmations are not really sent).

The end-to-end demo script is appendix A of the DRD: a remote fix (act 1), escalation to an on-site visit with approval, access confirmation, field mode and signed berita acara (act 2), then knowledge base and data isolation (acts 3 and 4).

## Checks

```bash
npm run lint
npm run test       # domain unit tests, then API integration tests against the local database
npm run build
```

The API tests reset the demo data before they run. `apps/api/test/flow.test.ts` follows the DRD acceptance criteria AC-01, AC-02, AC-03, AC-04, AC-05, AC-07, AC-08, AC-09, AC-11, the closing cases CL-03 and CL-04, and the dispatch cycle up to the signed berita acara. `packages/domain` tests the priority matrix, case status transitions, Garansi Plus validity, and the SLA calendars.

## Configuration

API settings live in `apps/api/.env` (template: `apps/api/.env.example`): database URL, port, allowed web origins, the public web URL printed on QR stickers, JWT secret, upload folder, and demo mode. SLA targets, matching rules, operational parameters, the must-onsite list, and the safety checklist are stored in the database and edited from the Pengaturan and Keselamatan pages.

Values the DRD marks as placeholders (certification level names, 24/7 service hours, legal text for the remote-guidance terms) are labelled as such in the UI until the business owners decide them.

## Repository layout

```
apps/
  api/        NestJS API, Prisma schema and seed, embedded PostgreSQL script, integration tests
  web/        Next.js app (src/app routes per portal, src/components, src/lib)
packages/
  domain/     shared rules and schemas
infra/        docker-compose for PostgreSQL
docs/         design requirement document
```
