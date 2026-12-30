// GoRide SG passenger + driver web apps. No dependencies (Node >=20).
// Data: Supabase REST with SUPABASE_SECRET_KEY (server env only, never client)
// when SUPABASE_URL+SUPABASE_SECRET_KEY set; otherwise in-memory demo mode.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {TIERS,haversineKm,quote}=require('./fare');
const PORT=process.env.PORT||4100, SECRET=process.env.SESSION_SECRET||'dev-only-change-me';
const SB=process.env.SUPABASE_URL, KEY=process.env.SUPABASE_SECRET_KEY;
const demo=!SB||!KEY;
const mem={passengers:[],drivers:[],rides:[]};
let seq=1;
async function sb(table,method='GET',body,query=''){
  const r=await fetch(`${SB}/rest/v1/${table}${query}`,{method,headers:{apikey:KEY,Authorization:`Bearer ${KEY}`,'Content-Type':'application/json',Prefer:'return=representation'},body:body?JSON.stringify(body):undefined});
  const t=await r.text(); let d; try{d=JSON.parse(t)}catch{d=t}
  if(!r.ok) throw new Error(`supabase ${table} ${r.status}: ${t.slice(0,200)}`);
  return d;
}
const hash=p=>crypto.createHash('sha256').update('goride:'+p).digest('hex');
const sign=o=>{const b=Buffer.from(JSON.stringify(o)).toString('base64url');return b+'.'+crypto.createHmac('sha256',SECRET).update(b).digest('base64url')};
const verify=t=>{try{const[b,s]=t.split('.');if(crypto.createHmac('sha256',SECRET).update(b).digest('base64url')!==s)return null;return JSON.parse(Buffer.from(b,'base64url'))}catch{return null}};
function send(res,code,obj){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
function body(req){return new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}})})}
const auth=(req,role)=>{const u=verify((req.headers.authorization||'').replace('Bearer ',''));return u&&u.role===role?u:null};

// --- data layer (ride_orders schema already exists; goride_passengers/drivers new, see schema.sql)
async function findUser(table,phone){ if(demo) return mem[table].find(u=>u.phone===phone);
  const rows=await sb(table==='passengers'?'goride_passengers':'goride_drivers','GET',null,`?phone=eq.${encodeURIComponent(phone)}&limit=1`); return rows[0]; }
async function createUser(table,u){ if(demo){u.id=seq++;mem[table].push(u);return u;}
  const rows=await sb(table==='passengers'?'goride_passengers':'goride_drivers','POST',u); return rows[0]; }
async function listRides(filter){ if(demo) return mem.rides.filter(filter);
  const q=filter.q||''; return sb('ride_orders','GET',null,`?order=created_at.desc&limit=100${q}`); }
async function createRide(r){ if(demo){r.id='demo-'+(seq++);r.created_at=new Date().toISOString();mem.rides.unshift(r);return r;}
  const rows=await sb('ride_orders','POST',r); return rows[0]; }
async function patchRide(id,patch,guardStatus){ if(demo){const r=mem.rides.find(x=>x.id===id); if(!r||(guardStatus&&r.status!==guardStatus))return null; Object.assign(r,patch);return r;}
  const rows=await sb('ride_orders','PATCH',{...patch,updated_at:new Date().toISOString()},`?id=eq.${id}${guardStatus?`&status=eq.${guardStatus}`:''}`); return rows[0]||null; }

const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://x'), p=url.pathname;
  try{
    if(p==='/api/health') return send(res,200,{ok:true,service:'goride-sg',mode:demo?'demo-memory':'supabase'});
    if(p==='/'||p==='/passenger') return file(res,'passenger.html');
    if(p==='/driver') return file(res,'driver.html');
    if(p==='/api/tiers') return send(res,200,{tiers:TIERS});
    if(req.method==='POST'&&p==='/api/quote'){const b=await body(req);const km=haversineKm(+b.pickup_lat,+b.pickup_lng,+b.dropoff_lat,+b.dropoff_lng);
      return send(res,200,{fare_cents:quote(b.tier,km),distance_km:km,estimated:km==null});}
    // auth: passenger / driver signup+login (phone+password)
    const m=p.match(/^\/api\/(passenger|driver)\/(signup|login)$/);
    if(req.method==='POST'&&m){const role=m[1],table=role+'s',b=await body(req);
      const phone=String(b.phone||'').replace(/\D/g,''); if(phone.length<8||!b.password) return send(res,400,{error:'Phone and password required'});
      let u=await findUser(table,phone);
      if(m[2]==='signup'){ if(u) return send(res,409,{error:'Already registered, log in'});
        u=await createUser(table,{name:b.name||'',phone,password_hash:hash(b.password),...(role==='driver'?{plate:b.plate||'',vehicle:b.vehicle||'',licence:b.licence||'',approved:false,online:false}:{})});
      } else if(!u||u.password_hash!==hash(b.password)) return send(res,401,{error:'Wrong phone or password'});
      return send(res,200,{token:sign({role,id:u.id,phone,name:u.name}),user:{id:u.id,name:u.name,phone,approved:u.approved}});}
    // passenger rides
    if(p==='/api/passenger/rides'&&req.method==='POST'){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const b=await body(req); if(!b.pickup_address||!b.dropoff_address) return send(res,400,{error:'Pickup and drop-off required'});
      const km=haversineKm(+b.pickup_lat,+b.pickup_lng,+b.dropoff_lat,+b.dropoff_lng);
      const fare=quote(b.tier||'economy',km);
      const ride=await createRide({customer_id:typeof u.id==='number'?u.id:0,customer_name:u.name,customer_phone:u.phone,rider_name:b.rider_name||u.name,rider_phone:b.rider_phone||u.phone,
        pickup_address:b.pickup_address,pickup_lat:b.pickup_lat||null,pickup_lng:b.pickup_lng||null,dropoff_address:b.dropoff_address,dropoff_lat:b.dropoff_lat||null,dropoff_lng:b.dropoff_lng||null,
        vehicle_tier:b.tier||'economy',fare_cents:fare,total_cents:fare,distance_km:km,estimated:km==null,payment_method:b.payment_method||'Cash',status:'searching'});
      return send(res,201,{ride});}
    if(p==='/api/passenger/rides'&&req.method==='GET'){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const rides=await listRides(Object.assign(r=>r.customer_phone===u.phone,{q:`&customer_phone=eq.${encodeURIComponent(u.phone)}`}));
      return send(res,200,{rides});}
    const cancel=p.match(/^\/api\/passenger\/rides\/([^/]+)\/cancel$/);
    if(req.method==='POST'&&cancel){const u=auth(req,'passenger');if(!u)return send(res,401,{error:'Log in first'});
      const r=await patchRide(cancel[1],{status:'cancelled'},'searching'); if(!r)return send(res,409,{error:'Cannot cancel now'});
      return send(res,200,{ride:r});}
    // driver
    if(p==='/api/driver/jobs'&&req.method==='GET'){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const rides=await listRides(Object.assign(r=>r.status==='searching'||r.driver_phone===u.phone,{q:`&or=(status.eq.searching,driver_phone.eq.${encodeURIComponent(u.phone)})`}));
      return send(res,200,{jobs:rides});}
    const act=p.match(/^\/api\/driver\/rides\/([^/]+)\/(accept|arrived|start|complete)$/);
    if(req.method==='POST'&&act){const u=auth(req,'driver');if(!u)return send(res,401,{error:'Log in first'});
      const next={accept:['searching','assigned'],arrived:['assigned','arrived'],start:['arrived','started'],complete:['started','completed']}[act[2]];
      const patch={status:next[1]}; if(act[2]==='accept'){patch.driver_name=u.name;patch.driver_phone=u.phone;}
      const r=await patchRide(act[1],patch,next[0]); if(!r)return send(res,409,{error:'Job no longer available / wrong step'});
      return send(res,200,{ride:r});}
    return send(res,404,{error:'Not found'});
  }catch(e){return send(res,500,{error:String(e.message||e)})}
});
function file(res,name){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,'public',name)))}
if(require.main===module) server.listen(PORT,()=>console.log(`goride-sg on ${PORT} mode=${demo?'demo':'supabase'}`));
module.exports=server;

function send(res,code,obj){if(res.headersSent){try{res.end()}catch(e){}return;}res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));}
function file(res,name){if(res.headersSent){try{res.end()}catch(e){}return;}const data=fs.readFileSync(path.join(__dirname,name));res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(data);}
