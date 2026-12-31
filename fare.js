// GoRide fare — Jayson confirmed 2026-12-31: Car follows TADA-like pricing.
// Rides: Car / Car Premium / Car Large only. No Bike, no Taxi.
// Amounts in cents. quote(): base + perKm x road km + perMin x trip minutes,
// floored at min. Road km = straight-line km x 1.3. When trip minutes are not
// supplied, estimate them at 30 km/h (same estimate as search.js driveRoute).
// Premium/Large keep their previous component ratios to Car, rounded to cents;
// minimum fares are unchanged from the previous table.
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
module.exports={TIERS,LEGACY,normalizeTier,haversineKm,quote};
