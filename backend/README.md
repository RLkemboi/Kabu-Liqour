# LIQA KABU backend

Express + Prisma + Postgres. The server decides every price, total, permission and legal rule; the app only shows what the server sends.

## Run it on your PC

```bash
cd backend
npm install
cp .env.example .env            # then fill in DATABASE_URL and JWT_SECRET
npx prisma migrate deploy       # creates the tables
SEED_ADMIN_PHONE=07XXXXXXXX SEED_ADMIN_PASSWORD=choose-one npm run db:seed
npm run dev                     # API on http://localhost:8787
```

On Windows PowerShell, set seed variables first (`$env:SEED_ADMIN_PHONE="07..."` and so on), then `npm run db:seed`.

Access codes: run `node scripts/hash-access-code.js <6 digits>` and put the output in `CUSTOMER_ACCESS_CODE_HASH` / `ADMIN_ACCESS_CODE_HASH`. Without them (outside production) codes are not asked for.

Tests need a separate, empty Postgres database whose name ends in `_test` (it is wiped each run):

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/liqa_test npm test
```

## Mock data (seed)

All prices are placeholders to be replaced from the admin dashboard.

- 12 products in 6 types (Whiskey, Cane, Rum, Gin, Brandy, Liqueur), each in 3 sizes: Quarter 250 ml, Half 500 ml, Mzinga 750 ml.
  Mzinga = menu price; Quarter = 36% and Half = 66% of it, rounded to KES 10. Buy price = 80% of sell. Stock 12 per size.
- 5 bundles (Kabu Starter, Cane Trio Tasting, Weekend Rum Duo, Whiskey Night, Premium Pair). The "separate price" anchor and saving are computed from current single prices.
- 26 Kabu Eats places with placeholder road distances from the Kabarak point.
- Store settings placeholders: till `123456`, WhatsApp `254700000000`, licence `TEMPLATE-LICENCE` expiring 2027-06-30, hours 10:00 to midnight every day. **Replace all of these before launch.**

The seed only adds what is missing; it never overwrites or deletes.

## Rules enforced on the server

| Rule | Where |
| --- | --- |
| 18+ by date of birth (Nairobi date) | sign-up and every order |
| 6-digit customer access code entered once (stands in for SMS) | every order |
| Admin code entered at each sign-in (12 h proof) | every admin route |
| Legal hours per weekday, Africa/Nairobi time | `/quote`, every order |
| Licence number present and not expired | `/store`, `/quote`, every order; admin red alert 14 days before |
| Sales mode Delivery vs Showcase (legal fallback switch) | `/store`, `/quote`, every order |
| Prices, bundle prices, fees and totals from the database only | `/quote`, every order |
| Delivery fee = KES 20 + KES 25/km, distance rounded up to 500 m | `/places`, `/quote`, every order |
| Stock checked for singles and bundle bottles together | `/quote`, every order; taken once at payment match (row-locked) |
| M-Pesa code is 10 letters and digits, used once only | every order (unique index) |
| Blocked places refused | every order |
| Admin role for every `/api/admin` route; denied attempts logged | all admin routes |
| Handover ID check result logged (never ID photos); refusal returns stock | `/admin/orders/:id/handover` |

## API

Customer (send `Authorization: Bearer <token>` where marked 🔒)

| Method | Path | What |
| --- | --- | --- |
| GET | `/api/health` | Database reachable |
| GET | `/api/store` | Till, WhatsApp, open now?, reasons ordering is blocked, hours, fee rule |
| GET | `/api/catalog` | Types, products with 3 sizes (price, in stock), bundles with anchor and saving |
| GET | `/api/places` | Delivery places with fee |
| POST | `/api/quote` | Server-priced cart: `{items:[{type:'single',productSizeId,qty}\|{type:'bundle',bundleId,qty}], fulfilment, placeId?}` |
| GET | `/api/auth/me` 🔒 | Current user (or null) and the steps still needed: `needs.profile`, `needs.accessCode`, `needs.adminCode` |
| POST | `/api/auth/profile` 🔒 | `{name, dateOfBirth:'YYYY-MM-DD'}` once after sign-up. Under 18: refused, logged, sign-in deleted |
| POST | `/api/auth/access-code` 🔒 | `{code}`: customer code, once. 8 wrong in 15 min locks the account for 15 min |
| POST | `/api/auth/admin-code` 🔒 | `{code}`: admin code, each sign-in. Returns `{proof}`; send it as `x-access-proof` on admin calls |
| POST | `/api/auth/dev/signup`, `/api/auth/dev/login` | Local mode only: `{phone, password}` → `{token}` (stands in for Supabase) |
| POST | `/api/orders` 🔒 | Quote body + `mpesaCode, agreedIdCheck:true, room?, floor?, dropOff? ('DOOR'\|'GATE'), note?` |
| GET | `/api/orders` 🔒 | My orders |
| GET | `/api/orders/:id` 🔒 | One order, customer view (simple status; rider only while on the way) |

Admin (all 🔒, role ADMIN, plus `x-access-proof` when the admin code is configured)

| Method | Path | What |
| --- | --- | --- |
| GET | `/api/admin/dashboard` | Orders by status, low stock, licence alerts |
| GET | `/api/admin/orders?status=NEW,PAID` | Order list |
| GET | `/api/admin/orders/:id` | Order detail |
| POST | `/api/admin/orders/:id/payment` | `{action:'match'}` or `{action:'reject', reason}` |
| POST | `/api/admin/orders/:id/status` | `{to:'PACKING'\|'READY_FOR_PICKUP'\|'ON_THE_WAY'\|'CANCELLED'}` |
| POST | `/api/admin/orders/:id/rider` | `{name, phone}` |
| POST | `/api/admin/orders/:id/handover` | `{result:'PASSED'\|'NO_ID'\|'UNDER_AGE'\|'INTOXICATED'\|'NO_ONE_HOME', notes?}` |
| GET/POST/PATCH | `/api/admin/products[/:id]` | Products |
| PUT | `/api/admin/products/:id/sizes/:size` | Add or set a size `{sellPriceKes, buyPriceKes, stockQty?, lowStockAt?, active?}` |
| PATCH | `/api/admin/sizes/:id` | Price and stock per size; `stockDelta` for deliveries in |
| GET/POST/PATCH | `/api/admin/categories[/:id]` | Types |
| GET/POST/PATCH | `/api/admin/bundles[/:id]` | Bundles `{name, slug, priceKes, items:[{productSizeId, qty}]}` |
| GET/POST/PATCH | `/api/admin/places[/:id]` | Places, distance, block with reason |
| GET/PATCH | `/api/admin/settings` | Till, WhatsApp, licence, sales mode, fees, pickup, min age (never below 18) |
| PUT | `/api/admin/hours` | All 7 weekdays `[{weekday, opensAt, closesAt, closed}]` |
| GET | `/api/admin/users`, POST `/api/admin/users/:id/role` | Make someone ADMIN or CUSTOMER |
| GET | `/api/admin/audit` | Who did what, when |

## Order lifecycle

Staff status → what the customer sees:

`NEW` → Placed · `PAYMENT_REJECTED` → Payment problem · `PAID` → Payment confirmed · `PACKING`, `RIDER_ASSIGNED` → Preparing · `ON_THE_WAY` → On the way (rider name and phone shown) · `READY_FOR_PICKUP` → Ready for pickup · `DELIVERED` → Delivered / Collected · `REFUSED` → Not delivered · `CANCELLED` → Cancelled.

## Accounts (same as Kabu Eats)

Copied from Kabu Eats `server/src/auth/` and `web/src/api/auth.ts`, with LIQA's changes.

1. The **browser** signs up and signs in with Supabase Auth: `auth.signUp({ phone, password, options: { data: { name } } })`, `auth.signInWithPassword({ phone, password })`. Phones are `+2547XXXXXXXX`. If "Confirm phone" is on in Supabase, the customer also enters the SMS code (`verifyOtp`); at launch it is off (no SMS).
2. The API verifies the Supabase access token with the project's JWKS (ES256/RS256, issuer and audience checked) and finds the `User` row by the Supabase user id. A confirmed phone change is synced to our row.
3. **LIQA change:** there is no row until the customer sends name + date of birth to `POST /api/auth/profile`. The server refuses under 18 (logged, and the Supabase sign-in is deleted). Phones listed in `ADMIN_PHONES` get role ADMIN; everyone else is CUSTOMER. No staff roles.
4. Customer access code: one shared code, entered once. The server writes `app_metadata.access_code_ok` in Supabase (users can't edit that) and on our row. The app then refreshes its session.
5. Admin code: a second shared code, entered at every sign-in. It returns a 12-hour HMAC proof tied to that sign-in session, sent as `x-access-proof` (Kabu Eats' staff-code proof).

Supabase settings: Phone provider ON, "Confirm phone" OFF at launch.

`AUTH_MODE=local` (development and tests) replaces step 1 with `/api/auth/dev/signup` and `/dev/login`, backed by the `LocalCredential` table. It cannot start when `NODE_ENV=production`.

Supabase mode has been tested with a fake JWKS server (token checks). It has **not yet been tested against a real Supabase project**.
