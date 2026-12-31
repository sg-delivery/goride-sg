// GoRide SG passenger + driver web apps. No dependencies (Node >=20).
// Passenger-only, Singapore only, rides: Car / Car Premium / Car Large.
// Data: Supabase REST with SUPABASE_SECRET_KEY (server env only, never client)
// when SUPABASE_URL+SUPABASE_SECRET_KEY set; otherwise in-memory demo mode.
// New tables (goride_messages/locations/payments/erp_charges, see schema.sql):
// if Jayson has not run that SQL yet, those features degrade with a clear
// 503 and booking/Cash keep working — nothing here adds columns to ride_orders.
// PDVL/TDVL check (2026-12-31): driver self-checks OneMotoring (own NRIC/FIN
// + date of birth + captcha there, never in GoRide — no NRIC/DOB/photo is
// collected or stored here), declares Active + expiry, admin approves. If the
// licence_* columns are not in the DB yet, type+expiry ride in `licence` text.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {TIERS,PLATFORM_FEE,DRIVER_SPLIT,CARD_FEE,normalizeTier,haversineKm,quote,splitFare,priceQuote}=require('./fare');
const {searchAddress,driveRoute,validSg}=require('./search');
const hitpay=require('./hitpay');
const {detectErpCharges}=require('./erp');
const PORT=process.env.PORT||4100, SECRET=process.env.SESSION_SECRET||'dev-only-change-me';
const SB=process.env.SUPABASE_URL, KEY=process.env.SUPABASE_SECRET_KEY;
const demo=!SB||!KEY;
const REQUIRE_APPROVAL=process.env.REQUIRE_DRIVER_APPROVAL!=='0';
const PUBLIC_URL=(process.env.APP_PUBLIC_URL||'https://goride-sg.onrender.com').replace(/\/$/,'');
const mem={passengers:[],drivers:[],rides:[],messages:[],locations:[],payments:[],erp_charges:[]};
let seq=1;
async function sb(table,method='GET',body,query='',prefer='return=representation'){
  const r=await fetch(`${SB}/rest/v1/${table}${query}`,{method,headers:{apikey:KEY,Authorization:`Bearer ${KEY}`,'Content-Type':'application/json',Prefer:prefer},body:body?JSON.stringify(body):undefined});
  const t=await r.text(); let d; try{d=JSON.parse(t)}catch{d=t}
  if(!r.ok) throw new Error(`supabase ${table} ${r.status}: ${t.slice(0,200)}`);
  return d;
}
// scrypt for new passwords; legacy unsalted sha256 still verifies (old accounts).
function hash(p){const salt=crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(String(p),salt,64).toString('hex')}`;}
function verifyHash(p,stored){if(!stored)return false;
  if(stored.startsWith('scrypt$')){const[,salt,h]=stored.split('$');
    return crypto.timingSafeEqual(Buffer.from(h,'hex'),crypto.scryptSync(String(p),salt,64));}
  return stored===crypto.createHash('sha256').update('goride:'+p).digest('hex');}
const sign=o=>{const b=Buffer.from(JSON.stringify({...o,exp:Date.now()+30*24*3600*1000})).toString('base64url');return b+'.'+crypto.createHmac('sha256',SECRET).update(b).digest('base64url')};
const verify=t=>{try{const[b,s]=t.split('.');if(crypto.createHmac('sha256',SECRET).update(b).digest('base64url')!==s)return null;
  const o=JSON.parse(Buffer.from(b,'base64url'));return o.exp&&o.exp<Date.now()?null:o;}catch{return null}};
function send(res,code,obj){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
function body(req){return new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}})})}
const auth=(req,role)=>{const u=verify((req.headers.authorization||'').replace('Bearer ',''));return u&&u.role===role?u:null};
const anyAuth=req=>verify((req.headers.authorization||'').replace('Bearer ',''));

// --- data layer
async function findUser(table,phone){ if(demo) return mem[table].find(u=>u.phone===phone);
  const rows=await sb(table==='passengers'?'goride_passengers':'goride_drivers','GET',null,`?phone=eq.${encodeURIComponent(phone)}&limit=1`); return rows[0]; }
async function createUser(table,u){ if(demo){u.id=seq++;mem[table].push(u);return u;}
  const t=table==='passengers'?'goride_passengers':'goride_drivers';
  try{const rows=await sb(t,'POST',u); return rows[0];}
  catch(e){ if(table!=='drivers'||!/licence_(type|expiry|status|checked_at|reject_reason)/.test(e.message))throw e;
    const{licence_type,licence_expiry,licence_status,licence_checked_at,licence_reject_reason,...old}=u; // schema.sql not run yet
    const rows=await sb(t,'POST',old); return rows[0]; } }
async function updateDriver(phone,patch){ if(demo){const d=mem.drivers.find(x=>x.phone===phone);if(!d)return null;Object.assign(d,patch);return d;}
  const q=`?phone=eq.${encodeURIComponent(phone)}`;
  try{const rows=await sb('goride_drivers','PATCH',patch,q);return rows[0]||null;}
  catch(e){ if(!/licence_(type|expiry|status|checked_at|reject_reason)/.test(e.message))throw e;
    const{licence_type,licence_expiry,licence_status,licence_checked_at,licence_reject_reason,...old}=patch;
    const rows=await sb('goride_drivers','PATCH',old,q);return rows[0]||null; } }
// --- PDVL/TDVL licence check helpers
const ONEMOTORING_URL='https://onemotoring.lta.gov.sg/content/onemotoring/home/driving/vocational_licence/vocational_licence_renewal.html';
const sgToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Singapore',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const encodeLicence=(type,expiry)=>`${type} exp ${expiry}`;
function parseLicence(d){ if(!d)return{type:null,expiry:null,status:'pending',checked_at:null,reject_reason:null,expired:false};
  const text=String(d.licence||'');
  const type=(['PDVL','TDVL'].includes(d.licence_type)?d.licence_type:(text.match(/\b(PDVL|TDVL)\b/i)||[])[1]||'').toUpperCase()||null;
  let expiry=d.licence_expiry?String(d.licence_expiry).slice(0,10):(text.match(/\b(\d{4}-\d{2}-\d{2})\b/)||[])[1]||null;
  if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry))expiry=null;
  return{type,expiry,status:d.licence_status||(d.approved?'active':'pending'),
    checked_at:d.licence_checked_at||null,reject_reason:d.licence_reject_reason||null,
    expired:Boolean(expiry&&expiry<sgToday())}; }
function validateLicenceInput(b){ const type=String(b.licence_type||'').toUpperCase(),expiry=String(b.licence_expiry||'');
  if(!['PDVL','TDVL'].includes(type))return{error:'Choose PDVL or TDVL'};
  const m=expiry.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const validDate=m&&new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).toISOString().slice(0,10)===expiry;
  if(!validDate)return{error:'Enter your PDVL/TDVL expiry date'};
  if(expiry<sgToday())return{error:'PDVL/TDVL expiry date is already past — renew first, check OneMotoring shows Active, then sign up'};
  const declared=b.licence_active_declared===true||b.onemotoring_active===true||b.licence_declared_active===true;
  if(!declared)return{error:'Check OneMotoring first, then tick: I checked OneMotoring today and my PDVL/TDVL status is Active'};
  return{type,expiry}; }
function licenceGateFor(d){ const licence=parseLicence(d);
  if(!REQUIRE_APPROVAL)return{ok:true,reason:null,licence};
  if(licence.status==='rejected')return{ok:false,licence,
    reason:`PDVL/TDVL check not approved${licence.reject_reason?': '+licence.reject_reason:''} — check OneMotoring shows Active, then update your licence below for admin to re-check`};
  if(licence.expired)return{ok:false,licence,
    reason:'PDVL/TDVL expired — renew, check OneMotoring Active, then update expiry'};
  if(!d||!d.approved)return{ok:false,licence,reason:'Waiting admin PDVL/TDVL check — admin must approve before you can take jobs'};
  if(!licence.expiry)return{ok:false,licence,reason:'PDVL/TDVL expiry not recorded — admin must record your licence expiry before you can take jobs'};
  return{ok:true,reason:null,licence}; }
const driverMePayload=d=>{const gate=licenceGateFor(d);return{
  user:{id:d.id,name:d.name,phone:d.phone,plate:d.plate||'',vehicle:d.vehicle||'',approved:Boolean(d.approved)},
  licence:gate.licence,can_take_jobs:gate.ok,gate_reason:gate.reason,onemotoring_url:ONEMOTORING_URL};};
async function listRides(filter){ if(demo) return mem.rides.filter(filter);
  return sb('ride_orders','GET',null,`?order=created_at.desc&limit=100${filter.q||''}`); }
async function getRide(id){ if(demo) return mem.rides.find(r=>String(r.id)===String(id))||null;
  const rows=await sb('ride_orders','GET',null,`?id=eq.${encodeURIComponent(id)}&limit=1`); return rows[0]||null; }
async function createRide(r){ if(demo){r.id='demo-'+(seq++);r.created_at=new Date().toISOString();mem.rides.unshift(r);return r;}
  const rows=await sb('ride_orders','POST',r); return rows[0]; }
async function patchRide(id,patch,guardStatus){ if(demo){const r=mem.rides.find(x=>String(x.id)===String(id)); if(!r||(guardStatus&&r.status!==guardStatus))return null; Object.assign(r,patch);return r;}
  const rows=await sb('ride_orders','PATCH',{...patch,updated_at:new Date().toISOString()},`?id=eq.${encodeURIComponent(id)}${guardStatus?`&status=eq.${guardStatus}`:''}`); return rows[0]||null; }
// New-table helpers. missing=true when schema.sql not run yet (degrade, don't crash).
async function tableRows(table,query,filter){ if(demo) return{rows:mem[table].filter(filter||(()=>true))};
  try{return{rows:await sb('goride_'+table,'GET',null,query)}}catch(e){return{rows:[],missing:true,error:e}} }
async function tableInsert(table,row){ if(demo){row.id=seq++;row.created_at=new Date().toISOString();mem[table].push(row);return{row};}
  try{const rows=await sb('goride_'+table,'POST',row);return{row:rows[0]}}catch(e){return{missing:true,error:e}} }
async function paidRideIds(){const{rows,missing}=await tableRows('payments','?status=eq.paid&select=ride_id&limit=500',p=>p.status==='paid');
  return{ids:new Set(rows.map(r=>String(r.ride_id))),missing};}
async function enrich(rides){ if(!rides.length)return rides;
  const ids=rides.map(r=>String(r.id));
  const pay=await tableRows('payments',`?ride_id=in.(${ids.map(encodeURIComponent).join(',')})&order=created_at.desc`,p=>ids.includes(String(p.ride_id)));
  const erp=await tableRows('erp_charges',`?ride_id=in.(${ids.map(encodeURIComponent).join(',')})`,c=>ids.includes(String(c.ride_id)));
  const phones=[...new Set(rides.map(r=>r.driver_phone).filter(Boolean))];
  const loc=phones.length?await tableRows('locations',`?phone=in.(${phones.map(encodeURIComponent).join(',')})`,l=>phones.includes(l.phone)):{rows:[]};
  return rides.map(r=>{const p=pay.rows.find(x=>String(x.ride_id)===String(r.id));
    const charges=erp.rows.filter(x=>String(x.ride_id)===String(r.id));
    const l=loc.rows.find(x=>x.phone===r.driver_phone);
    const fare=r.fare_cents||0,total=r.total_cents||fare,split=splitFare(fare,r.payment_method);
    const fee=total>fare?Math.min(split.platform_fee_cents,total-fare):0;
    const cfee=r.payment_method==='Card'?Math.max(0,total-fare-fee):0;
    return{...r,vehicle_tier:normalizeTier(r.vehicle_tier),total_cents:total,platform_fee_cents:fee,card_fee_cents:cfee,
      driver_earn_cents:split.driver_earn_cents,company_commission_cents:split.company_commission_cents,
      company_cents:split.company_commission_cents+fee,
      payment_status:r.payment_method==='Cash'?'cash':(p?p.status:'unpaid'),
      erp_total_cents:charges.reduce((s,c)=>s+(c.amount_cents||0),0),erp_charges:charges,
      driver_location:l?{lat:l.lat,lng:l.lng,updated_at:l.updated_at}:null};});}
const rideParty=(ride,u)=>Boolean(ride&&u&&((u.role==='passenger'&&ride.customer_phone===u.phone)||(u.role==='driver'&&ride.driver_phone===u.phone)));

const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://x'), p=url.pathname;
  try{
    if(p==='/api/health') return send(res,200,{ok:true,service:'goride-sg',mode:demo?'demo-memory':'supabase',payments:hitpay.configured()});
    if(p==='/'||p==='/passenger') return file(res,'passenger.html');
    if(p==='/driver') return file(res,'driver.html');
    if(p==='/api/config') return send(res,200,{tiers:TIERS,platform_fee:PLATFORM_FEE,driver_split:DRIVER_SPLIT,card_fee:CARD_FEE,payments_enabled:hitpay.configured(),
      payment_methods:hitpay.configured()?['Cash','Card','PayNow']:['Cash'],support:'support@goridesg.com',singapore_only:true});
    if(p==='/api/tiers') return send(res,200,{tiers:TIERS});
    if(p==='/api/search'&&req.method==='GET'){const results=await searchAddress(url.searchParams.get('q'));
      return send(res,200,{results,source:results.length?'onemap':'none'});}
    if(req.method==='POST'&&p==='/api/route'){const b=await body(req);
      const route=await driveRoute({lat:b.from_lat,lng:b.from_lng},{lat:b.to_lat,lng:b.to_lng});
      if(!route)return send(res,400,{error:'Singapore pickup and drop-off points required'});
      return send(res,200,{route});}
    if(req.method==='POST'&&p==='/api/quote'){const b=await body(req);const km=haversineKm(+b.pickup_lat,+b.pickup_lng,+b.dropoff_lat,+b.dropoff_lng);
      return send(res,200,{...priceQuote(b.tier,km,null,b.payment_method),distance_km:km,estimated:km==null});}
    // auth: passenger / driver signup+login (phone+password)
    const m=p.match(/^\/api\/(passenger|driver)\/(signup|login)$/);
    if(req.method==='POST'&&m){const role=m[1],table=role+'s',b=await body(req);
      const phone=String(b.phone||'').replace(/\D/g,''); if(phone.length<8||!b.password) return send(res,400,{error:'Phone and password required'});
      let u=await findUser(table,phone);
      if(m[2]==='signup'){ if(u) return send(res,409,{error:'Already registered, log in'});
        let driverFields={};
        if(role==='driver'){const lic=validateLicenceInput(b); // NRIC/DOB/photo never read or stored
          if(lic.error)return send(res,400,{error:lic.error,onemotoring_url:ONEMOTORING_URL});
          driverFields={plate:b.plate||'',vehicle:b.vehicle||'',licence:encodeLicence(lic.type,lic.expiry),
            licence_type:lic.type,licence_expiry:lic.expiry,licence_status:'pending',
            licence_checked_at:null,licence_reject_reason:null,approved:false,online:false};}
        u=await createUser(table,{name:b.name||'',phone,password_hash:hash(b.password),...driverFields});
      } else if(!u||!verifyHash(b.password,u.password_hash)) return send(res,401,{error:'Wrong phone or password'});
      const out={token:sign({role,id:u.id,phone,name:u.name}),user:{id:u.id,name:u.name,phone,approved:u.approved}};
      if(role==='driver')Object.assign(out,driverMePayload(u));
      return send(res,200,out);}
    // passenger rides
    if(p==='/api/passenger/rides'&&req.method==='POST'){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const b=await body(req); if(!b.pickup_address||!b.dropoff_address) return send(res,400,{error:'Pickup and drop-off required'});
      const method=['Cash','Card','PayNow'].includes(b.payment_method)?b.payment_method:'Cash';
      if(method!=='Cash'&&!hitpay.configured())return send(res,503,{error:'Card/PayNow not set up yet — please choose Cash'});
      const km=haversineKm(+b.pickup_lat,+b.pickup_lng,+b.dropoff_lat,+b.dropoff_lng);
      const tier=normalizeTier(b.tier),fare=quote(tier,km),price=splitFare(fare,method);
      const ride=await createRide({customer_id:typeof u.id==='number'?u.id:0,customer_name:u.name,customer_phone:u.phone,rider_name:b.rider_name||u.name,rider_phone:b.rider_phone||u.phone,
        pickup_address:b.pickup_address,pickup_lat:b.pickup_lat||null,pickup_lng:b.pickup_lng||null,dropoff_address:b.dropoff_address,dropoff_lat:b.dropoff_lat||null,dropoff_lng:b.dropoff_lng||null,
        vehicle_tier:tier,fare_cents:fare,total_cents:price.total_cents,distance_km:km,estimated:km==null,payment_method:method,status:'searching'});
      return send(res,201,{ride:(await enrich([ride]))[0]});}
    if(p==='/api/passenger/rides'&&req.method==='GET'){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const rides=await listRides(Object.assign(r=>r.customer_phone===u.phone,{q:`&customer_phone=eq.${encodeURIComponent(u.phone)}`}));
      return send(res,200,{rides:await enrich(rides)});}
    const cancel=p.match(/^\/api\/passenger\/rides\/([^/]+)\/cancel$/);
    if(req.method==='POST'&&cancel){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const ride=await getRide(cancel[1]); if(!ride||ride.customer_phone!==u.phone)return send(res,404,{error:'Ride not found'});
      const r=await patchRide(cancel[1],{status:'cancelled'},'searching'); if(!r)return send(res,409,{error:'Cannot cancel now'});
      return send(res,200,{ride:r});}
    // HitPay: create checkout for own ride, verify by re-fetching from HitPay.
    const pay=p.match(/^\/api\/passenger\/rides\/([^/]+)\/pay$/);
    if(req.method==='POST'&&pay){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      if(!hitpay.configured())return send(res,503,{error:'Card/PayNow not set up yet — please choose Cash'});
      const ride=await getRide(pay[1]); if(!ride||ride.customer_phone!==u.phone)return send(res,404,{error:'Ride not found'});
      if(!['Card','PayNow'].includes(ride.payment_method))return send(res,400,{error:'This ride is Cash'});
      const reference=`GR-${ride.id}-${Date.now().toString(36).toUpperCase()}`;
      const amountCents=ride.total_cents||ride.fare_cents;
      const pr=await hitpay.createPaymentRequest({amountCents,reference,method:ride.payment_method,
        redirectUrl:`${PUBLIC_URL}/?paid=${encodeURIComponent(ride.id)}`,name:u.name});
      const ins=await tableInsert('payments',{ride_id:String(ride.id),reference,hitpay_id:String(pr.id||''),method:ride.payment_method,amount_cents:amountCents,status:'pending'});
      if(ins.missing)return send(res,503,{error:'Payment storage not set up yet — tell admin to run schema.sql'});
      return send(res,200,{checkout_url:pr.url,payment_request_id:pr.id,reference});}
    const verifyPay=p.match(/^\/api\/passenger\/rides\/([^/]+)\/pay\/verify$/);
    if(req.method==='POST'&&verifyPay){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const ride=await getRide(verifyPay[1]); if(!ride||ride.customer_phone!==u.phone)return send(res,404,{error:'Ride not found'});
      return send(res,200,await verifyPayment(ride,(await body(req)).payment_request_id));}
    if(req.method==='POST'&&p==='/api/hitpay/webhook'){const b=await body(req);
      const id=b.id||b.payment_request_id||b.data?.id;
      if(!id||!hitpay.configured())return send(res,200,{ok:true,ignored:true});
      const pr=await hitpay.getPaymentRequest(id); // never trust webhook body alone
      const ref=String(pr.reference_number||'');const rideId=(ref.match(/^GR-(.+)-[A-Z0-9]+$/)||[])[1];
      const ride=rideId?await getRide(rideId):null;
      if(ride)await verifyPayment(ride,id);
      return send(res,200,{ok:true});}
    // passenger <-> assigned driver chat
    const chat=p.match(/^\/api\/rides\/([^/]+)\/messages$/);
    if(chat&&(req.method==='GET'||req.method==='POST')){const u=anyAuth(req);if(!u)return send(res,401,{error:'Log in first'});
      const ride=await getRide(chat[1]); if(!rideParty(ride,u))return send(res,404,{error:'Ride not found'});
      if(req.method==='GET'){const{rows,missing}=await tableRows('messages',`?ride_id=eq.${encodeURIComponent(chat[1])}&order=created_at.asc&limit=200`,x=>String(x.ride_id)===String(chat[1]));
        if(missing)return send(res,503,{error:'Chat not set up yet — tell admin to run schema.sql'});
        return send(res,200,{messages:rows});}
      const text=String((await body(req)).body||'').trim().slice(0,500);if(!text)return send(res,400,{error:'Message required'});
      const ins=await tableInsert('messages',{ride_id:String(chat[1]),sender_role:u.role,sender_phone:u.phone,body:text});
      if(ins.missing)return send(res,503,{error:'Chat not set up yet — tell admin to run schema.sql'});
      return send(res,201,{message:ins.row});}
    // driver
    const driverGate=async u=>licenceGateFor(await findUser('drivers',u.phone));
    if(p==='/api/driver/me'&&req.method==='GET'){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const d=await findUser('drivers',u.phone);if(!d)return send(res,404,{error:'Driver account not found'});
      return send(res,200,driverMePayload(d));}
    if((p==='/api/driver/licence'||p==='/api/driver/licence/update')&&req.method==='POST'){
      const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const lic=validateLicenceInput(await body(req));
      if(lic.error)return send(res,400,{error:lic.error,onemotoring_url:ONEMOTORING_URL});
      const d=await updateDriver(u.phone,{licence:encodeLicence(lic.type,lic.expiry),licence_type:lic.type,
        licence_expiry:lic.expiry,licence_status:'pending',licence_checked_at:null,licence_reject_reason:null,approved:false});
      if(!d)return send(res,404,{error:'Driver account not found'});
      // Fallback DB (no licence_* columns): pending is derived from approved=false.
      return send(res,200,{...driverMePayload({...d,licence_type:lic.type,licence_expiry:lic.expiry,licence_status:'pending',approved:false}),
        message:'Licence updated — waiting admin PDVL/TDVL re-check before jobs'});}
    if(p==='/api/driver/jobs'&&req.method==='GET'){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const gate=await driverGate(u);
      if(!gate.ok)return send(res,403,{error:gate.reason,licence:gate.licence,can_take_jobs:false,gate_reason:gate.reason});
      let rides=await listRides(Object.assign(r=>r.status==='searching'||r.driver_phone===u.phone,{q:`&or=(status.eq.searching,driver_phone.eq.${encodeURIComponent(u.phone)})`}));
      const paid=await paidRideIds();
      rides=rides.filter(r=>r.driver_phone===u.phone||r.payment_method==='Cash'||paid.ids.has(String(r.id)));
      return send(res,200,{jobs:await enrich(rides)});}
    if(p==='/api/driver/location'&&req.method==='POST'){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const b=await body(req),fix={lat:+b.lat,lng:+b.lng};
      if(!validSg(fix))return send(res,400,{error:'Singapore GPS point required'});
      const prev=await tableRows('locations',`?phone=eq.${encodeURIComponent(u.phone)}&limit=1`,l=>l.phone===u.phone);
      const prevFix=prev.rows[0]?{lat:+prev.rows[0].lat,lng:+prev.rows[0].lng}:null;
      if(demo){const l=mem.locations.find(x=>x.phone===u.phone);
        if(l)Object.assign(l,{...fix,updated_at:new Date().toISOString()});else mem.locations.push({phone:u.phone,...fix,updated_at:new Date().toISOString()});}
      else{try{await sb('goride_locations','POST',{phone:u.phone,...fix,updated_at:new Date().toISOString()},'?on_conflict=phone','resolution=merge-duplicates,return=representation');}
        catch(e){return send(res,503,{error:'Location storage not set up yet — tell admin to run schema.sql'});}}
      // ERP: only on the driver's own started ride, deduped per gantry.
      let erp=[];
      const active=(await listRides(Object.assign(r=>r.driver_phone===u.phone&&r.status==='started',{q:`&driver_phone=eq.${encodeURIComponent(u.phone)}&status=eq.started`}))).filter(r=>r.driver_phone===u.phone&&r.status==='started')[0];
      if(active&&prevFix){const existing=await tableRows('erp_charges',`?ride_id=eq.${encodeURIComponent(active.id)}`,c=>String(c.ride_id)===String(active.id));
        erp=detectErpCharges({prevFix,currFix:fix,status:active.status,alreadyCharged:existing.rows.map(c=>c.gantry_id)});
        for(const c of erp)await tableInsert('erp_charges',{ride_id:String(active.id),...c});}
      return send(res,200,{ok:true,erp_new:erp});}
    const act=p.match(/^\/api\/driver\/rides\/([^/]+)\/(accept|arrived|start|complete)$/);
    if(req.method==='POST'&&act){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const gate=await driverGate(u);
      if(!gate.ok)return send(res,403,{error:gate.reason,licence:gate.licence,can_take_jobs:false,gate_reason:gate.reason});
      const ride=await getRide(act[1]);if(!ride)return send(res,404,{error:'Job not found'});
      if(act[2]!=='accept'&&ride.driver_phone!==u.phone)return send(res,403,{error:'Not your job'});
      if(act[2]==='accept'&&ride.payment_method!=='Cash'){const paid=await paidRideIds();
        if(!paid.ids.has(String(ride.id)))return send(res,409,{error:'Waiting passenger Card/PayNow payment'});}
      const next={accept:['searching','assigned'],arrived:['assigned','arrived'],start:['arrived','started'],complete:['started','completed']}[act[2]];
      const patch={status:next[1]}; if(act[2]==='accept'){patch.driver_name=u.name;patch.driver_phone=u.phone;}
      const r=await patchRide(act[1],patch,next[0]); if(!r)return send(res,409,{error:'Job no longer available / wrong step'});
      return send(res,200,{ride:(await enrich([r]))[0]});}
    return send(res,404,{error:'Not found'});
  }catch(e){return send(res,500,{error:String(e.message||e)})}
});
async function verifyPayment(ride,paymentRequestId){
  const{rows,missing}=await tableRows('payments',`?ride_id=eq.${encodeURIComponent(ride.id)}&order=created_at.desc`,x=>String(x.ride_id)===String(ride.id));
  if(missing)return{paid:false,error:'Payment storage not set up yet'};
  const row=rows.find(x=>!paymentRequestId||String(x.hitpay_id)===String(paymentRequestId))||rows[0];
  if(!row)return{paid:false,status:'unpaid'};
  if(row.status==='paid')return{paid:true,status:'paid'};
  if(!hitpay.configured())return{paid:false,status:row.status};
  const pr=await hitpay.getPaymentRequest(row.hitpay_id);
  if(!hitpay.isPaid(pr)||String(pr.reference_number||'')!==row.reference)return{paid:false,status:String(pr.status||row.status)};
  if(demo)row.status='paid';
  else await sb('goride_payments','PATCH',{status:'paid',paid_at:new Date().toISOString()},`?id=eq.${row.id}`);
  return{paid:true,status:'paid'};
}
function file(res,name){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,'public',name)))}
if(require.main===module) server.listen(PORT,()=>console.log(`goride-sg on ${PORT} mode=${demo?'demo':'supabase'}`));
server._test={licenceGateFor,parseLicence,validateLicenceInput,encodeLicence,sgToday,ONEMOTORING_URL};
module.exports=server;
