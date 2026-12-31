# GoRide SG rebuild (no Rork)
Passenger `/` + driver `/driver`, one Node service, no dependencies.
Passenger-only, Singapore only, rides Car / Car Premium / Car Large (confirmed
2026-12-31, no Bike/Taxi). Reuses existing `ride_orders` + goride-sg-admin.
Jayson decision 2026-12-31: finish server first, then one-time Android wrapper;
after wrapper, changes deploy to server, no Play upload each time.

## Status 2026-12-31 (local code finished, NOT deployed in this pass)
Done in code + tests (`npm test`):
- 3 tiers only (legacy economy/comfort/premium/xl keys normalized). Car fare
  TADA-like, Jayson confirmed 2026-12-31: S$2.80 base + S$0.65/km +
  S$0.22/min (minutes estimated at 30 km/h); Premium/Large proportional,
  minimums unchanged — see `FARE-CONFIRM.md`.
- Address search: OneMap server-side (env below) + Photon browser fallback;
  GPS pickup button; OneMap-tile map (OSM fallback) with pickup/drop/driver pins;
  `/api/route` road route/ETA from OneMap or labelled estimate.
- Driver GPS watch → `/api/driver/location` (10 s), passenger sees driver pin.
- Passenger ↔ assigned-driver chat (`goride_messages`), ownership-checked.
- HitPay hosted checkout Card (`card`) + PayNow (`paynow_online`), env-only;
  disabled safe state when env missing (UI disables, server 503, Cash works).
  Paid only after server re-fetches payment request; unpaid Card/PayNow jobs
  hidden from drivers and cannot be accepted. Charged total = fare +
  customer platform fee (+ card fee on Card), see below.
- ERP auto-detection on started trips (LTA data in `data/`, car 1.0x, dedupe
  per gantry, `goride_erp_charges`), shown to passenger/driver. Charging
  policy TBC (recommend passenger pays, 100% driver, as SG Delivery).
- Customer platform fee (Jayson 2026-12-31, follow TADA): S$1.14 fare <= S$18,
  S$1.36 fare > S$18, on top of fare, all payment methods. Card fee customer
  pays, Card only: 1.96% + S$0.24 on fare + platform fee. Driver keeps 80% of
  fare, company 20% commission + platform fee; fees never deducted from driver.
  Stored as fare_cents/total_cents, breakdown derived in API, no new DB columns.
- Driver approval gate enforced (PDVL/TDVL, TADA/Panda-style check added
  2026-12-31): sign-up needs licence type (PDVL/TDVL) + future expiry date +
  declaration "I checked OneMotoring today and my PDVL/TDVL status is Active"
  (driver keys own NRIC/FIN + date of birth + captcha on OneMotoring; GoRide
  never collects/stores NRIC, date of birth or licence photo). Jobs and
  accept/arrived/start/complete are blocked (403 with reason) when waiting
  admin check, rejected (reason shown), approved with no expiry recorded, or
  expiry before today (Asia/Singapore). `/api/driver/me` returns licence
  type/expiry/status + gate reason; `POST /api/driver/licence` (renewal)
  resets `licence_status='pending'` + `approved=false` for admin re-check.
  Set `REQUIRE_DRIVER_APPROVAL=0` only for demo/testing.
- Admin PDVL/TDVL check procedure: driver self-checks OneMotoring first
  (Active + expiry; NRIC-covered screenshot only if needed, outside the app —
  never ask for NRIC/date of birth in chat). To approve, set in Supabase
  `approved=true`, `licence_status='active'`, `licence_type`,
  `licence_expiry`, `licence_checked_at=now()`. To reject, set
  `licence_status='rejected'`, `licence_reject_reason='<reason>'`,
  `approved=false`. Existing approved drivers with no expiry recorded are
  blocked until admin records their expiry. If Jayson has not run the updated
  `schema.sql` yet, sign-up/renewal still work: type+expiry are encoded in the
  existing `licence` text (`PDVL exp YYYY-MM-DD`) and parsed back.
- scrypt password hashing (legacy sha256 still verifies), 30-day session
  tokens, ride ownership checks on cancel/chat/driver actions, HTML escaping.
- New-job banner + chime + browser notification while driver page open.
  True closed-app push still needs wrapper/FCM later.

Degrade-safe deploy: new tables missing (schema.sql not run) → chat/location/
payment/ERP return clear 503, booking + Cash keep working. No new columns are
written to `ride_orders`.

## Still needs Jayson (in order)
1. ERP policy answer (`FARE-CONFIRM.md`; fare, platform fee, card fee and
   80/20 split confirmed 2026-12-31).
2. Run updated `schema.sql` in Supabase SQL Editor himself (new goride_* tables
   + `licence_type/licence_expiry/licence_status/licence_checked_at/
   licence_reject_reason` columns on `goride_drivers`, RLS on, no policies) —
   show him first, SQL gate. Until then the licence text fallback above works.
3. Render env pasted by Jayson himself on laptop (names only, never in chat):
   `HITPAY_API_KEY`, `HITPAY_SALT`, `ONEMAP_EMAIL`, `ONEMAP_EMAIL_PASSWORD`
   (or `ONEMAP_TOKEN`), check `APP_PUBLIC_URL=https://goride-sg.onrender.com`.
   Existing: `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server only), `SESSION_SECRET`.
4. Driver-login merge decision: existing drivers are Supabase Auth + `drivers`
   (admin side); this server uses `goride_drivers`. Decide migrate/link, and who
   approves drivers (`approved=true`) until merged. Existing goride_drivers are
   locked out by the approval gate until approved.
5. Deploy: local folder is NOT a git repo; repo `sg-delivery/goride-sg` deploy
   path could not be verified from here, so nothing was pushed/deployed.
   Verify repo/branch/Render auto-deploy, then push + test live with test
   accounts (booking, Card/PayNow small real test, chat, GPS, ERP).
6. Wrapper (later, after server live-tested): Android shells
   `com.goridesg.customer` / `com.goridesg.driver`, versionCode above current
   Play (driver 1.0.7 rel 8; passenger versionCode unknown — Play Console
   screenshot from Jayson), upload-key check/reset if key was Rork's,
   Jayson uploads AABs himself. Listing words still change only in Play Console.
7. Singpass driver sign-up: clearance pending, publish nothing referencing
   Singpass/Myinfo until it comes; then official button + external browser.
8. Rork deletion 13 Jan 2027: do NOT log in / tap Keep account.

## Known gaps remaining
- No closed-app push (needs wrapper/FCM), no Singpass yet, driver accounts
  not merged with admin/Supabase Auth, split calculated but no payout transfer,
  ERP rates refresh due Jan 2027, passenger accounts from Rork app not migrated.
