# FolioDesk

Self-hosted web application for PDF homework assignments, teacher annotations, distraction-free student worksheets, and scrubbable activity review timelines. Designed to run cleanly on a single localhost server (SQLite + local disk storage) so it can be exposed behind a `cloudflared` tunnel or reverse proxy.

## Features

- **Role-based Auth & Admin Approval:** `admin`, `teacher`, and `student` roles with email/password signup, pending approval workflow, user management, and classroom roster enrollment.
- **PDF.js Teacher Annotation Editor:** Upload PDFs, draw freehand strokes, circle areas, highlight regions, and place instruction prompts directly over every page using percentage-normalized coordinates.
- **Minimal Student Workspace:** Clean assignment list and distraction-free PDF viewer where students click anywhere to add/move text boxes, save progress, submit, and revise/resubmit (preserving every attempt version).
- **Silent Activity Telemetry (No Clipboard Reading):** Batches and flushes focus/tab changes (`visibilitychange`, `blur`, `focus`), pointer events, typing activity/timing (`keydown`, `beforeinput`, `input`, debounced snapshots), and paste occurrence flags (never reading or storing `clipboardData`) using periodic batch requests and `navigator.sendBeacon()`.
- **Scrubbable Teacher Review Timeline:** Inspect typing burst spans, idle gaps, tab/focus changes, and paste markers from Start to Submit (plus separate attempt tabs for revisions) with live PDF text-box state playback.

## Quick Start (Localhost)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and set your own admin credentials and session secret:

```bash
cp .env.example .env
```

```env
PORT=3000
NODE_ENV=development
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-with-a-strong-password
SESSION_SECRET=replace-with-a-long-random-secret
DATABASE_PATH=./data/foliodesk.sqlite
UPLOAD_DIR=./data/uploads
APP_URL=http://localhost:3000
```

> If `ADMIN_EMAIL` and `ADMIN_PASSWORD` are not set on first run, the login screen presents a one-time setup form to create the administrator account. Setting them in `.env` always takes precedence.

### 3. Run in development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Build and run for production

```bash
npm run build
NODE_ENV=production npm start
```

### 5. Expose via Cloudflare Tunnel (`cloudflared`)

```bash
cloudflared tunnel --url http://localhost:3000
```

Set `APP_URL` in `.env` to your public tunnel URL if desired.

## Scripts

- `npm run dev` — Starts Express server with Vite middleware on `PORT` (default `3000`).
- `npm run build` — Builds the React frontend to `dist/`.
- `npm start` — Runs the server with Node.js (requires Node 22+ for built-in `node:sqlite`).
- `npm test` — Runs unit tests for overlay geometry and activity timeline logic.
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`).

## Storage & Privacy

- All data is stored locally in SQLite (`DATABASE_PATH`, default `./data/foliodesk.sqlite`).
- Uploaded PDFs are stored on local disk (`UPLOAD_DIR`, default `./data/uploads`) under generated UUID filenames with MIME and `%PDF-` header checks.
- Paste events only record timestamp, page, and text box ID; clipboard contents are never read or transmitted.
