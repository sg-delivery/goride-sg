# GoRide fare — TADA-like Car fare confirmed 31 Dec 2026

Rides confirmed 31 Dec 2026: **Car / Car Premium / Car Large only** (no Bike, no Taxi).
Jayson chose: **follow TADA price** — Car base S$2.80, S$0.65/km, S$0.22/min.
Premium/Large keep their previous component ratios to Car, rounded to cents.
Minimum fares are unchanged from the previous table.

## Current fare table (fare.js)
Fare = base + per-km × road distance + per-minute × trip minutes, minimum fare applies.
Road distance = straight-line distance × 1.3. Trip minutes are estimated at
30 km/h when no route duration is supplied (same estimate as the route ETA).

| Ride | Base | Per km | Per min | Minimum |
|---|---|---|---|---|
| Car | S$2.80 | S$0.65 | S$0.22 | S$6.80 |
| Car Premium | S$6.50 | S$1.40 | S$0.47 | S$16.80 |
| Car Large | S$5.00 | S$0.95 | S$0.32 | S$12.80 |

## Example trips (straight-line distance → fare passenger sees)
| Trip | Car | Car Premium | Car Large |
|---|---|---|---|
| Short, 3 km | S$7.05 | S$16.80 | S$12.80 |
| Medium, 5 km | S$9.89 | S$21.71 | S$15.34 |
| Long, 10 km | S$16.97 | S$36.92 | S$25.67 |
| Cross-island, 20 km | S$31.14 | S$67.34 | S$46.34 |

## Still to confirm
1. Peak-hour or late-night extra? (None now.)
2. Waiting time / cancellation fee? (None now.)
3. ERP: passenger pays on top, 100% to driver, same as SG Delivery? (Recommended.)
4. HitPay fee: company absorb, or add to passenger like SG Delivery card fee?
   (Now: fare only charged, company absorbs.)
5. Driver pay split % for GoRide trips? (Not in server yet — needed before real payouts.)
