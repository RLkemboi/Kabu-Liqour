# LIQA KABU backend

Express + Prisma + Postgres. The server decides every price, total, permission and legal rule; the app only shows what the server sends.

## Run it on your PC

```bash
cd backend
npm install
cp .env.example .env            # then fill in DATABASE_URL and JWT_SECRET
npx prisma migrate deploy       # creates the tables
SEED_ACCESS_CODE=123456 SEED_ADMIN_PHONE=07XXXXXXXX SEED_ADMIN_PASSWORD=choose-one npm run db:seed
npm run dev                     # API on http://localhost:8787
```

On Windows PowerShell, set seed variables first: `$env:SEED_ACCESS_CODE="123456"` and so on, then `npm run db:seed`.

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
| 6-digit access code entered once (stands in for SMS) | every order |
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
| POST | `/api/auth/signup` | `{name, phone, dateOfBirth:'YYYY-MM-DD', password}` |
| POST | `/api/auth/login` | `{phone, password}` |
| POST | `/api/auth/access-code` 🔒 | `{code:'123456'}` |
| GET | `/api/auth/me` 🔒 | Current user |
| POST | `/api/orders` 🔒 | Quote body + `mpesaCode, agreedIdCheck:true, room?, floor?, dropOff? ('DOOR'\|'GATE'), note?` |
| GET | `/api/orders` 🔒 | My orders |
| GET | `/api/orders/:id` 🔒 | One order, customer view (simple status; rider only while on the way) |

Admin (all 🔒, role ADMIN)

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
| POST | `/api/admin/access-code` | Change the 6-digit access code |
| GET | `/api/admin/users`, POST `/api/admin/users/:id/role` | Make someone ADMIN or CUSTOMER |
| GET | `/api/admin/audit` | Who did what, when |

## Order lifecycle

Staff status → what the customer sees:

`NEW` → Placed · `PAYMENT_REJECTED` → Payment problem · `PAID` → Payment confirmed · `PACKING`, `RIDER_ASSIGNED` → Preparing · `ON_THE_WAY` → On the way (rider name and phone shown) · `READY_FOR_PICKUP` → Ready for pickup · `DELIVERED` → Delivered / Collected · `REFUSED` → Not delivered · `CANCELLED` → Cancelled.

## Accounts

`AUTH_MODE=local` stores bcrypt hashes in `User.passwordHash` and signs its own tokens: good for development and tests.
`AUTH_MODE=supabase` creates phone users through the Supabase Admin API (confirmed, no SMS) and signs in with phone + password; the API verifies Supabase tokens with the project's JWKS. The `User` row uses the Supabase user id. Supabase mode is written but **not yet tested against a real Supabase project**.
