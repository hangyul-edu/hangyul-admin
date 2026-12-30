# 한귤 · Hangyul — Admin Portal

The desktop-first web portal for operating Hangyul: user management, content
CMS (courses, lectures and videos, sentences, quizzes), AI-generated content
review, learning analytics, commerce (plans, coupons, subscriptions,
payments), operational content (banners, notices, FAQ), notifications,
operations queues, settings and the audit trail. React + Vite + TypeScript,
served at the **root of its own domain** (`/users`, `/operations`, …).

Hangyul is three repositories that work together:

| Repository                                                            | What it is                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [hangyul-learn-app](https://github.com/hangyul-edu/hangyul-learn-app) | The member web app                                                                                           |
| **hangyul-admin** (this one)                                          | The admin portal                                                                                             |
| hangyul-api                                                           | The backend API both apps call; it owns admin roles, scopes and the audit log (`docs/admin-portal.md` there) |

---

## 1. Requirements

- **Node.js 22, 22.22 or newer** (`engines` in `package.json`, `.nvmrc`: run `nvm use`) and npm.
  Not 20: `livekit-client` (the speech test page) bundles `machina`, which
  declares Node 22.22 as its minimum; the builds and tests are run on Node 22.
- The **Hangyul API** running and reachable, and an account with an admin
  role. The first super admin is an existing member account promoted on the
  API server with `scripts/promote_super_admin.py` (hangyul-api's
  `docs/super-admin-promotion.md`); further admins are granted on the
  portal's **관리자 계정** page. The portal signs in with email and password.

## 2. Install

```bash
git clone https://github.com/hangyul-edu/hangyul-admin.git
cd hangyul-admin
npm install
cp .env.example .env    # optional; the defaults suit local development
```

Clone it next to `hangyul-api` and `hangyul-learn-app` in the same parent
folder: the API's tests check this repository's wording catalog and audit
labels there.

| Variable              | Purpose                                                                                                                                                                                                     | Default                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `VITE_API_BASE_URL`   | API base URL. **Leave empty** for local development → the portal calls `/api`, which the dev server proxies. Deployed builds **must** set the API's https URL, e.g. `https://api.talkhangyul.com` (see §5). | _(empty → `/api`)_      |
| `VITE_DEV_BACKEND`    | Where the dev server forwards `/api` (dev only).                                                                                                                                                            | `http://127.0.0.1:8000` |
| `VITE_MEMBER_APP_URL` | The member app's address, for the "멤버 앱으로 돌아가기" link on the access-denied screen. Optional.                                                                                                        | _(empty → no link)_     |
| `CSP_LIVEKIT_URL`     | Build only: the LiveKit server the page's Content-Security-Policy lets the speech test page reach — the API's `LIVEKIT_URL`, e.g. `wss://livekit.example.com` (§5).                                         | _(empty → blocked)_     |

`VITE_*` values are inlined at build time: change one, rebuild.

## 3. Run locally

```bash
npm run dev
```

Open **http://localhost:5174**. `/api` is proxied to the API, so there are no
CORS issues. This is the portal's only development address: the member app's
dev server (hangyul-learn-app, port 5173) does not serve it.

## 4. Test

```bash
npm test              # vitest + Testing Library (jsdom); the API layer is mocked
npm run typecheck
npm run lint          # ESLint
npm run format:check  # Prettier (.prettierrc.json: defaults + 120 columns); `npm run format` rewrites
npm run contract:check  # every API call in src/ matches contract/api-contract.json
npm run check         # all of the above
npm run test:e2e      # Playwright; first time: npx playwright install chromium
```

**API contract.** `contract/api-contract.json` holds only the endpoints and
fields this app uses (this repository is public; the API's OpenAPI is not).
After changing an API call, regenerate it from the API's OpenAPI, dumped in a
`hangyul-api` checkout:

```bash
APP_ENV=test python -c 'import json; from apps.api.main import app; print(json.dumps(app.openapi()))' > /tmp/openapi.json
npm run contract:update -- /tmp/openapi.json                    # in this repository
node scripts/api-contract.mjs --against /tmp/openapi.json       # does that API still satisfy this app?
```

**End to end.** `e2e/` drives the production build, served with the headers in
`vercel.json`, against a mocked API whose answers are checked against the
contract. An unmocked call, an uncaught error or a CSP violation fails the test.

**CI and deployment.** GitHub Actions (`.github/workflows/ci.yml`) runs all of
this on every push. Vercel deploys on push without waiting for it, so its own
build (`npm run build:vercel`) runs the contract check and `npm test` first and
inspects the bundle (`scripts/check-build.mjs`): when one fails, the previous
deployment stays live. End-to-end tests run in GitHub Actions only.

## 5. Build and deploy

```bash
npm run build         # type-checks, then bundles into dist/
npm run preview       # serves the build at http://localhost:5174
```

The portal is built for the root of its domain: everything lands in `dist/`
and refers to `/assets/…`. It is deployed on its own **Vercel** project and
calls the API (hangyul-api, on AWS) cross-origin. The API never serves the
portal.

**Old `/admin/…` addresses.** The portal used to live under `/admin`.
Bookmarks and shared links keep working: on Vercel, `/admin` and
`/admin/<page>` redirect permanently (308) to `/` and `/<page>`, keeping the
query string (the browser keeps the `#fragment`); on any other host — the dev
server included — the app rewrites such an address to its page before
routing (`src/admin/lib/legacyPath.ts`). `/admins` (the admin accounts page)
is a current address and is never rewritten.

### Vercel project

| Setting               | Value                                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Git repository        | `hangyul-edu/hangyul-admin`                                                                                                                                                                            |
| Root Directory        | the repository root                                                                                                                                                                                    |
| Framework preset      | Vite — `vercel.json` sets build `npm run build:vercel` (§4), output `dist`, every route → `index.html` (real files such as `/assets/*` are served first), and the `/admin/…` redirects above           |
| Node.js               | 22.x — Vercel takes it from `engines` in `package.json` (`^22.22.0`)                                                                                                                                   |
| `VITE_API_BASE_URL`   | **Required.** The API's https URL, no `/api` suffix, e.g. `https://api.talkhangyul.com`. A Vercel build without an https value fails on purpose: the `/api` default would call the portal's own domain |
| `VITE_MEMBER_APP_URL` | Optional — the member app's address, e.g. `https://talkhangyul.com` (the access-denied screen links to it)                                                                                             |
| `CSP_LIVEKIT_URL`     | The API's `LIVEKIT_URL` (`wss://…`). Empty → the page's policy blocks LiveKit on the speech test page; the build log warns                                                                             |
| Domain                | the portal's domain, e.g. `admin.talkhangyul.com`; the portal opens at `https://<admin-domain>/`                                                                                                       |

`VITE_*` and `CSP_LIVEKIT_URL` values are read at build time: change one,
redeploy with the build cache cleared.

`vercel.json` also sets the response headers: on every path `nosniff`, a
`strict-origin-when-cross-origin` referrer policy, `X-Frame-Options: DENY`
and the Content-Security-Policy header below (no other site can frame the
portal and steer an admin's clicks); on the hashed `/assets/*`, a year-long
`immutable` cache.

### Content-Security-Policy

The portal keeps its session in `localStorage`, so the policy is the backstop
if an XSS ever slips through. Two policies are enforced together;
`src/csp.ts` lists every source and why it is there:

- **The header** (`vercel.json`, the same on every deployment): scripts only
  from the portal itself — no inline script, no `eval`; styles and fonts
  only from the portal (fonts also `data:`), no inline styles; no plugins, no frames in or out
  (`frame-src 'none'`, `frame-ancestors 'none'`), `base-uri 'self'`, forms
  only to the portal, fetches over https/wss only.
- **The page's `<meta>`**, written into `index.html` by the build: the same,
  with `connect-src` narrowed to this build's `VITE_API_BASE_URL`,
  `CSP_LIVEKIT_URL`, Cloudflare Stream playback and the tus upload host
  (`upload.videodelivery.net`).

Images and media may come from any https host, because the storage bucket,
CDN and Stream account are admin-editable API settings. The boot watchdog is
`public/boot-watchdog.js`, not an inline script, and builds its message
with DOM calls (no style attributes). The build fails if `index.html` gains
an inline script, and `src/csp.test.ts` checks the header against
`src/csp.ts`; a new third-party script, style or API host must be added to
`src/csp.ts` and `vercel.json` together.

### What the API needs to know about the portal

| API setting         | Value                                                     | Why                                                                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_WEB_APP_URL` | the portal's origin, e.g. `https://admin.talkhangyul.com` | Allows the portal's cross-origin calls (Bearer token, no cookies). It is environment-only on purpose: the CORS list on the portal's settings page can be edited, and leaving the portal out there would otherwise lock every operator out |

The portal signs in with email and password only, so it needs no social-login
or payment-return settings.

Any other static host works the same way: publish `dist/`, serve
`index.html` for every route that is not a file (SPA fallback), and send the
response headers in `vercel.json`.

## 6. Project structure

```
hangyul-admin/
├─ index.html              # entry
├─ public/boot-watchdog.js # explains a blocked/failed load
├─ vite.config.ts          # dev server :5174, /api → backend
├─ vercel.json             # build, redirects, response headers
└─ src/
   ├─ csp.ts               # the Content-Security-Policy (header + the build's <meta>)
   ├─ admin/               # the portal: main.tsx, App.tsx (router, at the domain root),
   │                       #   routes.tsx, auth.ts + AuthProvider.tsx (admin session +
   │                       #   scopes), api clients,
   │                       #   components/, pages/, lib/, styles/ (hgadm-*, hgins-*, hgbulk-* and hg-* classes),
   │                       #   hooks/ (useUnsavedChangesGuard + useDirtyBaseline + useGuardedClose: unsaved
   │                       #   edits — 연동·환경 설정, 알림 발송, 알림 설정, 요금제, the 공지 / FAQ / 배너,
   │                       #   코스 / 시리즈, 문제 and 문장 modal editors, the lecture's 기본 정보 form and
   │                       #   checkpoint draft — ask before a route change, a modal dismissal (backdrop,
   │                       #   Esc, 취소) and warn on tab close)
   ├─ lib/                 # http client (Bearer auth, refresh, error wording),
   │                       #   config, image crop, leagues, levels, HTML sanitizer…
   ├─ i18n/                # Korean error wording (operator catalog apiErrors.admin.ko.ts
   │                       #   first, then the member catalog; messages.ts fallbacks)
   ├─ hooks/toast.ts + ToastProvider.tsx
   └─ components/StreamVideo.tsx
```

`src/lib`, `src/i18n`, `src/hooks` and `src/components` began as
the member app's modules the portal used, and came along with their history
when the two apps were split into separate repositories. They are this
repository's own copies now, cut down to what the portal uses: it is
Korean-only, so it carries no translation layer. The backend's test suite
checks this repository's error wording (`src/i18n/locales/apiErrors.admin.ko.ts`
and `apiErrors.ko.ts`) and audit labels (`src/admin/lib/auditActions.ts`)
against the API.
