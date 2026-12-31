const assert=require('assert');process.env.PORT=4199;process.env.REQUIRE_DRIVER_APPROVAL='0';
delete process.env.HITPAY_API_KEY;delete process.env.HITPAY_SALT;
const s=require('../server');const B='http://127.0.0.1:4199';
async function call(p,m='GET',tok,body){const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},body:body?JSON.stringify(body):undefined});return[r.status,await r.json()]}
(async()=>{await new Promise(r=>s.listen(4199,r));
 let[,h]=await call('/api/health');assert(h.ok&&h.mode==='demo-memory'&&h.payments===false);
 let[,cfg]=await call('/api/config');assert.deepStrictEqual(Object.keys(cfg.tiers),['car','car_premium','car_large']);
 assert.deepStrictEqual(cfg.payment_methods,['Cash']); // HitPay env missing = safe disabled
 assert.deepStrictEqual([cfg.platform_fee.up_to_threshold_cents,cfg.platform_fee.above_threshold_cents,cfg.platform_fee.paid_by],[114,136,'customer']);
 assert.deepStrictEqual([cfg.driver_split.driver_percent,cfg.driver_split.company_percent],[80,20]);
 let[,q]=await call('/api/quote','POST',null,{tier:'car',pickup_lat:1.3048,pickup_lng:103.8318,dropoff_lat:1.3536,dropoff_lng:103.9452});
 assert(q.total_cents===q.fare_cents+q.platform_fee_cents&&q.platform_fee_cents===(q.fare_cents<=1800?114:136));
 assert(q.driver_earn_cents+q.company_commission_cents===q.fare_cents&&q.company_cents===q.company_commission_cents+q.platform_fee_cents);
 assert.deepStrictEqual([cfg.card_fee.percent,cfg.card_fee.fixed_cents,cfg.card_fee.paid_by,cfg.card_fee.applies_to],[1.96,24,'customer','Card']);
 let[,qc]=await call('/api/quote','POST',null,{tier:'car',payment_method:'Card',pickup_lat:1.3048,pickup_lng:103.8318,dropoff_lat:1.3536,dropoff_lng:103.9452});
 assert(qc.card_fee_cents===Math.round((qc.fare_cents+qc.platform_fee_cents)*0.0196)+24);
 assert(qc.total_cents===qc.fare_cents+qc.platform_fee_cents+qc.card_fee_cents&&qc.driver_earn_cents===q.driver_earn_cents);
 let[,qp]=await call('/api/quote','POST',null,{tier:'car',payment_method:'PayNow',pickup_lat:1.3048,pickup_lng:103.8318,dropoff_lat:1.3536,dropoff_lng:103.9452});
 assert(qp.card_fee_cents===0&&qp.total_cents===qp.fare_cents+qp.platform_fee_cents);
 let[,p]=await call('/api/passenger/signup','POST',null,{name:'Test',phone:'90000021',password:'1234567890'});
 let[,d]=await call('/api/driver/signup','POST',null,{name:'Driver',phone:'90000022',password:'1234567890',plate:'TEST1',
   licence_type:'PDVL',licence_expiry:'2099-12-31',licence_active_declared:true});
 assert(d.licence.type==='PDVL'&&d.licence.expiry==='2099-12-31'&&d.licence.status==='pending','driver signup records PDVL check');
 let[,p2]=await call('/api/passenger/signup','POST',null,{name:'Other',phone:'90000023',password:'1234567890'});
 // Card booking rejected while HitPay not set up; legacy tier key normalized
 let[cc]=await call('/api/passenger/rides','POST',p.token,{pickup_address:'Orchard',dropoff_address:'Tampines',tier:'economy',payment_method:'Card'});
 assert(cc===503,'card disabled state');
 let[code,ride]=await call('/api/passenger/rides','POST',p.token,{pickup_address:'Orchard',dropoff_address:'Tampines',tier:'economy',
   pickup_lat:1.3048,pickup_lng:103.8318,dropoff_lat:1.3536,dropoff_lng:103.9452});
 assert(code===201&&ride.ride.status==='searching'&&ride.ride.fare_cents>0&&ride.ride.vehicle_tier==='car');
 assert(ride.ride.total_cents===ride.ride.fare_cents+ride.ride.platform_fee_cents&&ride.ride.card_fee_cents===0,'Cash total = fare + platform fee, no card fee');
 assert(ride.ride.driver_earn_cents===Math.round(ride.ride.fare_cents*0.8),'driver 80% of fare, fee not deducted');
 assert(ride.ride.company_cents===ride.ride.company_commission_cents+ride.ride.platform_fee_cents,'company 20% + fee');
 const id=ride.ride.id;
 // ownership: other passenger cannot cancel or chat
 let[oc]=await call(`/api/passenger/rides/${id}/cancel`,'POST',p2.token);assert(oc===404);
 let[mc]=await call(`/api/rides/${id}/messages`,'POST',p2.token,{body:'hi'});assert(mc===404);
 for(const a of['accept','arrived','start']){let[c]=await call(`/api/driver/rides/${id}/${a}`,'POST',d.token);assert(c===200,a);}
 // chat both ways after assignment
 let[,msg]=await call(`/api/rides/${id}/messages`,'POST',p.token,{body:'I am at lobby'});assert(msg.message.body==='I am at lobby');
 let[,msgs]=await call(`/api/rides/${id}/messages`,'GET',d.token);assert(msgs.messages.length===1);
 // driver GPS + ERP endpoint accepts Singapore fix
 let[lc,loc]=await call('/api/driver/location','POST',d.token,{lat:1.3048,lng:103.8318});assert(lc===200&&loc.ok);
 let[bc]=await call('/api/driver/location','POST',d.token,{lat:3.1,lng:101.7});assert(bc===400,'non-SG fix rejected');
 let[c2]=await call(`/api/driver/rides/${id}/complete`,'POST',d.token);assert(c2===200);
 let[,mine]=await call('/api/passenger/rides','GET',p.token);
 assert(mine.rides[0].status==='completed'&&mine.rides[0].driver_location.lat===1.3048);
 let[c3]=await call(`/api/driver/rides/${id}/accept`,'POST',d.token);assert(c3===409);
 // route estimate labelled honestly when no OneMap token
 let[,rt]=await call('/api/route','POST',null,{from_lat:1.3048,from_lng:103.8318,to_lat:1.3536,to_lng:103.9452});
 assert(rt.route.distanceKm>0&&['onemap','estimate'].includes(rt.route.source));
 console.log('PASS booking->accept->chat->GPS->complete, card-disabled, ownership, fare',ride.ride.fare_cents);
 s.close();})().catch(e=>{console.error(e);process.exit(1)});
