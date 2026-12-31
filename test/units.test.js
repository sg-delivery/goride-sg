const assert=require('assert');
const {TIERS,normalizeTier,quote}=require('../fare');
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
console.log('PASS units: tiers, ERP detection/dedupe/weekend, HitPay disabled state');
