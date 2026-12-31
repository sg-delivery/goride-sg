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

## Example trips (straight-line distance → fare, before platform/card fees)
| Trip | Car | Car Premium | Car Large |
|---|---|---|---|
| Short, 3 km | S$7.05 | S$16.80 | S$12.80 |
| Medium, 5 km | S$9.89 | S$21.71 | S$15.34 |
| Long, 10 km | S$16.97 | S$36.92 | S$25.67 |
| Cross-island, 20 km | S$31.14 | S$67.34 | S$46.34 |

## Platform fee — customer pays, confirmed 31 Dec 2026
Jayson: platform fee customer pay, not driver pay to company. Follow TADA:
**S$1.14 when fare is S$18 or less, S$1.36 when fare is above S$18.**
Added on top of fare for Cash, Card and PayNow. Company receives it.
Example: S$10.00 fare + S$1.14 platform fee = customer pays S$11.14 (Cash).

## Card fee — customer pays, confirmed 31 Dec 2026
**Card only: 1.96% + S$0.24**, calculated on fare + platform fee.
Cash and PayNow: no card fee.
Example: S$10.00 fare + S$1.14 platform fee = S$11.14; card fee
1.96% of S$11.14 (S$0.22) + S$0.24 = S$0.46; customer pays **S$11.60** by Card.
Card fee is a payment-cost pass-through, not part of driver/company fare split.

## Driver pay split — confirmed 31 Dec 2026
Jayson confirmed: **company takes 20% commission, driver keeps 80% of the fare.**
Platform fee and card fee are NOT deducted from driver.
Example S$10.00 fare, Cash: customer pays S$11.14, driver earns S$8.00,
company S$2.00 commission + S$1.14 platform fee = S$3.14.
Server now stores fare_cents + total_cents (fare + fees) and derives
platform_fee_cents / card_fee_cents / driver_earn_cents / company_cents in API
responses; no new DB columns. Actual payout transfer to drivers still to build.

## Still to confirm
1. Peak-hour or late-night extra? (None now.)
2. Waiting time / cancellation fee? (None now.)
3. ERP: passenger pays on top, 100% to driver, same as SG Delivery? (Recommended.)
4. PayNow fee: none charged to customer now (card fee is Card only).
