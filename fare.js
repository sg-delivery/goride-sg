// GoRide fare — Jayson confirmed 2026-12-31: Car follows TADA-like pricing.
// Rides: Car / Car Premium / Car Large only. No Bike, no Taxi.
// Amounts in cents. quote(): base + perKm x road km + perMin x trip minutes,
// floored at min. Road km = straight-line km x 1.3. When trip minutes are not
// supplied, estimate them at 30 km/h (same estimate as search.js driveRoute).
// Premium/Large keep their previous component ratios to Car, rounded to cents;
// minimum fares are unchanged from the previous table.
// Jayson confirmed 2026-12-31: customer pays platform fee on top of fare,
// following TADA amounts: S$1.14 when fare <= S$18, S$1.36 when fare > S$18.
// Fare split: driver 80%, company 20% commission. Platform fee is NOT taken
// from driver; company receives 20% of fare + platform fee. ERP stays separate.
// Card fee also customer-paid (Jayson 2026-12-31): 1.96% + S$0.24, Card only,
// calculated on fare + platform fee. Cash/PayNow: no card fee. Card fee is a
// pass-through payment cost, not driver/company fare split.
const TIERS={
  car:{label:'Car',base:280,perKm:65,perMin:22,min:680},
  car_premium:{label:'Car Premium',base:650,perKm:140,perMin:47,min:1680},
  car_large:{label:'Car Large',base:500,perKm:95,perMin:32,min:1280},
};
// Old tier keys already stored on past ride_orders rows.
const LEGACY={economy:'car',comfort:'car',premium:'car_premium',xl:'car_large'};
function normalizeTier(tier){const t=String(tier||'car').toLowerCase();return TIERS[t]?t:(LEGACY[t]||'car');}
function haversineKm(a,b,c,d){if([a,b,c,d].some(v=>v==null||v===''||isNaN(v)))return null;const R=6371,t=x=>x*Math.PI/180,dLa=t(c-a),dLo=t(d-b),h=Math.sin(dLa/2)**2+Math.cos(t(a))*Math.cos(t(c))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
function quote(tier,km,minutes){const t=TIERS[normalizeTier(tier)];const dist=km==null?5:km*1.3;
  const mins=minutes==null||isNaN(minutes)?dist*2:Math.max(0,minutes);
  return Math.max(t.min,Math.round(t.base+t.perKm*dist+t.perMin*mins));}
const PLATFORM_FEE={threshold_cents:1800,up_to_threshold_cents:114,above_threshold_cents:136,paid_by:'customer'};
const DRIVER_SPLIT={driver_percent:80,company_percent:20,basis:'fare_cents'};
function platformFee(fareCents){return fareCents<=PLATFORM_FEE.threshold_cents?PLATFORM_FEE.up_to_threshold_cents:PLATFORM_FEE.above_threshold_cents;}
const CARD_FEE={percent:1.96,fixed_cents:24,paid_by:'customer',applies_to:'Card',basis:'fare_cents+platform_fee_cents'};
function cardFee(amountCents){return Math.round(amountCents*CARD_FEE.percent/100)+CARD_FEE.fixed_cents;}
function splitFare(fareCents,paymentMethod){const fare=Math.max(0,Math.round(fareCents||0));
  const driver=Math.round(fare*DRIVER_SPLIT.driver_percent/100),commission=fare-driver,fee=platformFee(fare);
  const method=['Cash','Card','PayNow'].includes(paymentMethod)?paymentMethod:'Cash';
  const cfee=method==='Card'?cardFee(fare+fee):0;
  return{fare_cents:fare,platform_fee_cents:fee,card_fee_cents:cfee,payment_method:method,total_cents:fare+fee+cfee,
    driver_earn_cents:driver,company_commission_cents:commission,company_cents:commission+fee};}
function priceQuote(tier,km,minutes,paymentMethod){return{tier:normalizeTier(tier),...splitFare(quote(tier,km,minutes),paymentMethod)};}
module.exports={TIERS,LEGACY,PLATFORM_FEE,DRIVER_SPLIT,CARD_FEE,normalizeTier,haversineKm,quote,platformFee,cardFee,splitFare,priceQuote};
