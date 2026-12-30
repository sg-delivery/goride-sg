# GoRide SG rebuild (no Rork)
Passenger `/` + driver `/driver`, one Node service, no dependencies.
Reuses existing `ride_orders` table + goride-sg-admin (admin/data already on Render/Supabase, safe from Rork deletion 13 Jan 2027).

## Deploy (NOT done — needs Jayson yes)
1. Show Jayson `schema.sql`, he checks/yes, run in Supabase SQL Editor (creates goride_passengers/goride_drivers, RLS on).
2. New GitHub repo `sg-delivery/goride-sg`, upload this folder.
3. Render free web service from repo: build `npm install`, start `npm start`.
4. Render env (Jayson pastes secrets himself, laptop): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server only), `SESSION_SECRET`.
5. Verify `/api/health` mode=supabase, test passenger booking + driver accept with test accounts.
6. Android WebView wrappers `com.goridesg.customer` / `com.goridesg.driver` (external-browser handling for Singpass/tel/maps like SG Delivery fix), versionCode above current Play (driver 1.0.7 rel 8; passenger versionCode unknown — need Play Console screenshot).
7. Play upload-key reset if key was Rork's (precedent com.sgdelivery.customer 6 Dec), Jayson uploads AABs himself.
8. Only then let Rork deletion proceed 13 Jan. Do NOT tap Keep account.

## Gaps / to confirm
- Fare table in fare.js is placeholder — no GoRide fare found in records. Jayson confirm base/per-km/min per tier.
- Existing GoRide driver accounts are Supabase Auth + `drivers` table (admin side); new driver login here is separate goride_drivers — migrate/link before launch, add admin approval gate enforcement (approved flag exists, not yet enforced in jobs), Singpass sign-up + official button + external browser.
- No maps/address search/GPS tracking, no HitPay card charge (Cash/Card recorded only), no push notifications, no chat, no ERP.
- Passenger accounts in Rork app (if any) not migrated — unknown schema.
