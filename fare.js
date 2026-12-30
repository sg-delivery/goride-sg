// GoRide fare — TO CONFIRM with Jayson (no fare table found in records).
const TIERS={economy:{label:'Economy',base:380,perKm:65,min:680},comfort:{label:'Comfort',base:480,perKm:80,min:880},premium:{label:'Premium',base:880,perKm:140,min:1680},xl:{label:'XL 6-seater',base:680,perKm:95,min:1280}};
function haversineKm(a,b,c,d){if([a,b,c,d].some(v=>v==null||isNaN(v)))return null;const R=6371,t=x=>x*Math.PI/180,dLa=t(c-a),dLo=t(d-b),h=Math.sin(dLa/2)**2+Math.cos(t(a))*Math.cos(t(c))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
function quote(tier,km){const t=TIERS[tier]||TIERS.economy;const dist=km==null?5:km*1.3;return Math.max(t.min,Math.round(t.base+t.perKm*dist));}
module.exports={TIERS,haversineKm,quote};
