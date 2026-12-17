# LIQA KABU web app (frontend)

Preact + Vite + TypeScript PWA. TanStack Query for server data, Signals for local state, plain CSS tokens.
Customer shop and the admin dashboard (`#/admin`) are one app.

## Run it on your PC

1. Start the backend first (see `../backend/README.md`). It listens on http://localhost:8787.
2. In this folder:
   ```
   npm install
   copy .env.example .env      (Windows)   or   cp .env.example .env
   npm run dev
   ```
3. Open http://localhost:5173. Vite forwards `/api` to the backend.

Leave `VITE_SUPABASE_URL` empty to use the backend's local dev accounts (`AUTH_MODE=local`).
Fill `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the public anon key, never the service-role key) to use Supabase sign-in.
`VITE_API_URL` is only needed when the API is on another domain in production.

## Scripts

- `npm run dev` : dev server with hot reload
- `npm run typecheck` : TypeScript check
- `npm run build` : typecheck + production build into `dist/`
- `npm run preview` : serve `dist/` on http://localhost:4173

## Screens

Customer: age gate, Home (Bundles | Singles, filters), Product (Quarter / Half / Mzinga), Cart, Sign in / Create account
(+ date of birth, + access code), Checkout (delivery or pickup, M-Pesa till + code), Order status, Account.
Admin: Orders (check payment, pack, rider, handover with ID result, cancel), Prices & stock per size, Bundles, Places, Settings
(sales mode, till, licence, fees, legal hours).

The server checks every price, the age, the hours, the licence and stock. The app only shows what the server says.

## Bottle photos

`public/bottles/` holds TEST-ONLY retailer photos and spin videos. They are git-ignored and must not be pushed or launched.
Real photos go in through the admin later (product `imageUrl` / `videoUrl`). Without a photo the app draws a plain bottle.
Safari and iPhone can't play the transparent WebM spins, so they show the still photo.

## Deploy (later, needs your approval)

Cloudflare Pages: build command `npm run build`, output folder `dist`, set the `VITE_*` variables in the Pages settings.
