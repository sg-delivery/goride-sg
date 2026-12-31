const assert=require('assert');
const {TIERS,PLATFORM_FEE,DRIVER_SPLIT,CARD_FEE,normalizeTier,quote,platformFee,cardFee,splitFare,priceQuote}=require('../fare');
const erp=require('../erp');
const hitpay=require('../hitpay');
// Tiers: Car / Car Premium / Car Large only, no Bike/Taxi anywhere
assert.deepStrictEqual(Object.values(TIERS).map(t=>t.label),['Car','Car Premium','Car Large']);
assert.strictEqual(normalizeTier('economy'),'car');
assert.strictEqual(normalizeTier('xl'),'car_large');
assert.strictEqual(normalizeTier('bike'),'car'); // unknown falls back, never a bike tier
assert(quote('car',null)>=TIERS.car.min&&quote('car_large',20)>quote('car',20));
// TADA-like Car fare confirmed 2026-12-31: S$2.80 + S$0.65/km + S$0.22/min.
// 10 straight-line km = 13 road km, estimated 26 min at 30 km/h.
assert.deepStrictEqual(
  [TIERS.car.base,TIERS.car.perKm,TIERS.car.perMin,TIERS.car.min],[280,65,22,680]);
assert.strictEqual(quote('car',10),1697);
assert.strictEqual(quote('car',10,20),1565); // explicit minutes override estimate
assert.strictEqual(quote('car',1,1),680); // minimum fare floor
// Premium/Large keep previous component ratios to Car (rounded), mins unchanged.
assert.deepStrictEqual(
  [TIERS.car_premium.base,TIERS.car_premium.perKm,TIERS.car_premium.perMin,TIERS.car_premium.min],
  [650,140,47,1680]);
assert.deepStrictEqual(
  [TIERS.car_large.base,TIERS.car_large.perKm,TIERS.car_large.perMin,TIERS.car_large.min],
  [500,95,32,1280]);
assert.strictEqual(quote('car_premium',10),3692);
assert.strictEqual(quote('car_large',10),2567);
// Customer platform fee (TADA amounts, Jayson 2026-12-31) + 80/20 fare split.
// Fee is on top of fare, paid by customer, never deducted from driver.
assert.deepStrictEqual(PLATFORM_FEE,{threshold_cents:1800,up_to_threshold_cents:114,above_threshold_cents:136,paid_by:'customer'});
assert.deepStrictEqual(DRIVER_SPLIT,{driver_percent:80,company_percent:20,basis:'fare_cents'});
assert.strictEqual(platformFee(1800),114); // fare exactly S$18
assert.strictEqual(platformFee(1801),136); // fare above S$18
assert.deepStrictEqual(splitFare(1000),{fare_cents:1000,platform_fee_cents:114,card_fee_cents:0,payment_method:'Cash',total_cents:1114,
  driver_earn_cents:800,company_commission_cents:200,company_cents:314});
assert.deepStrictEqual(splitFare(2000),{fare_cents:2000,platform_fee_cents:136,card_fee_cents:0,payment_method:'Cash',total_cents:2136,
  driver_earn_cents:1600,company_commission_cents:400,company_cents:536});
// Card fee customer-paid 1.96% + S$0.24 on fare+platform, Card only.
assert.deepStrictEqual(CARD_FEE,{percent:1.96,fixed_cents:24,paid_by:'customer',applies_to:'Card',basis:'fare_cents+platform_fee_cents'});
assert.strictEqual(cardFee(1114),46); // round(1114*1.96%)=22, +24
const card=splitFare(1000,'Card');
assert.deepStrictEqual([card.card_fee_cents,card.total_cents,card.driver_earn_cents,card.company_cents],[46,1160,800,314]);
assert.strictEqual(splitFare(1000,'PayNow').card_fee_cents,0);
assert.strictEqual(splitFare(1000,'Cash').total_cents,1114);
assert.strictEqual(splitFare(999).driver_earn_cents,799); // rounding, commission = remainder
assert.strictEqual(splitFare(999).driver_earn_cents+splitFare(999).company_commission_cents,999);
const pq=priceQuote('car',10); // fare 1697 <= 1800
assert.deepStrictEqual([pq.fare_cents,pq.platform_fee_cents,pq.total_cents],[1697,114,1811]);
// ERP: car rate only in weekday charging band, never weekend
assert(erp.GANTRY_COUNT>60);
const g=erp._test.GANTRIES.find(x=>erp.carRateCentsAt(x.group,Date.UTC(2026,11,28,0,30))>0); // Mon 08:30 SGT
assert(g,'a charging gantry exists Mon morning');
const prev={lat:g.lat-0.001,lng:g.lng},curr={lat:g.lat+0.001,lng:g.lng};
const charges=erp.detectErpCharges({prevFix:prev,currFix:curr,status:'started',alreadyCharged:[],at:Date.UTC(2026,11,28,0,30)});
assert(charges.some(c=>c.gantry_id===g.id&&c.amount_cents>0),'gantry crossing detected');
assert.strictEqual(erp.detectErpCharges({prevFix:prev,currFix:curr,status:'assigned',alreadyCharged:[],at:Date.UTC(2026,11,28,0,30)}).length,0,'no ERP before trip start');
assert.strictEqual(erp.detectErpCharges({prevFix:prev,currFix:curr,status:'started',alreadyCharged:[g.id],at:Date.UTC(2026,11,28,0,30)}).filter(c=>c.gantry_id===g.id).length,0,'dedupe per gantry');
assert.strictEqual(erp.carRateCentsAt(g.group,Date.UTC(2027,0,2,0,30)),null,'Saturday no ERP'); // Sat 08:30 SGT
// HitPay disabled without env; method codes per HitPay SG docs
delete process.env.HITPAY_API_KEY;delete process.env.HITPAY_SALT;
assert.strictEqual(hitpay.configured(),false);
assert.deepStrictEqual(hitpay.METHODS,{Card:'card',PayNow:'paynow_online'});
assert.strictEqual(hitpay.isPaid({status:'completed'}),true);
assert.strictEqual(hitpay.isPaid({status:'pending'}),false);
console.log('PASS units: tiers, platform fee 1.14/1.36, card fee 1.96%+0.24, 80/20 split, ERP, HitPay disabled');
