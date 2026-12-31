// Singapore address search + driving route, adapted from SG Delivery
// (sg-delivery-customer/server/search.js). OneMap needs a token: server mints
// its own JWT from ONEMAP_EMAIL / ONEMAP_EMAIL_PASSWORD env (Jayson pastes in
// Render himself), or uses ONEMAP_TOKEN until it expires. No env = search
// returns [] and the browser falls back to Photon directly (server IP is
// blocked by Photon, phone IP is not). Credentials never reach the client.
const UA='GoRide-SG/1.0 (contact: support@goridesg.com)';
let cached=null,staticDead=false;
const env=()=>({email:process.env.ONEMAP_EMAIL||'',password:process.env.ONEMAP_EMAIL_PASSWORD||'',token:process.env.ONEMAP_TOKEN||''});
function tokenExpiry(token){try{return Number(JSON.parse(Buffer.from(String(token).split('.')[1],'base64url').toString('utf8')).exp)||0}catch{return 0}}
async function mint(){const{email,password}=env();if(!email||!password)return null;
  try{const r=await fetch('https://www.onemap.gov.sg/api/auth/post/getToken',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(8000)});
    if(!r.ok)return null;const d=await r.json();if(!d.access_token)return null;
    cached={token:d.access_token,expiry:Number(d.expiry_timestamp)||0};return cached.token;}catch{return null}}
async function getToken(){const now=Math.floor(Date.now()/1000);
  if(cached&&cached.expiry-now>3600)return cached.token;
  const{token}=env();
  if(token&&!staticDead&&tokenExpiry(token)-now>60){cached={token,expiry:tokenExpiry(token)};return token;}
  return mint();}
const ABBREV=[[/\brd\b/gi,'road'],[/\bst\b/gi,'street'],[/\bave\b/gi,'avenue'],[/\bdr\b/gi,'drive'],[/\bcres\b/gi,'crescent'],[/\bjln\b/gi,'jalan'],[/\blor\b/gi,'lorong'],[/\bblk\b/gi,'block'],[/\bctrl\b/gi,'central']];
const expand=q=>ABBREV.reduce((o,[re,f])=>o.replace(re,f),q);
async function oneMapSearch(query,retry=true){const token=await getToken();if(!token)return[];
  const url=`https://www.onemap.gov.sg/api/common/elastic/search?searchVal=${encodeURIComponent(query)}&returnGeom=Y&getAddrDetails=Y&pageNum=1`;
  try{const r=await fetch(url,{headers:{'User-Agent':UA,Authorization:token},signal:AbortSignal.timeout(8000)});
    if((r.status===401||r.status===403)&&retry){if(cached&&cached.token===env().token)staticDead=true;cached=null;if(await mint())return oneMapSearch(query,false);return[];}
    if(!r.ok)return[];const d=await r.json();if(!Array.isArray(d.results))return[];
    return d.results.map(x=>({title:(x.BLK_NO?x.BLK_NO+' ':'')+(x.ROAD_NAME||x.SEARCHVAL||''),detail:x.ADDRESS||'',address:x.ADDRESS||'',lat:parseFloat(x.LATITUDE),lng:parseFloat(x.LONGITUDE)}))
      .filter(x=>x.address&&Number.isFinite(x.lat)&&Number.isFinite(x.lng));}catch{return[]}}
async function searchAddress(query){const q=String(query||'').trim();if(q.length<2)return[];
  let results=await oneMapSearch(q);
  if(results.length<3){const ex=expand(q);if(ex!==q){const seen=new Set(results.map(r=>r.address+r.lat));
    for(const r of await oneMapSearch(ex))if(!seen.has(r.address+r.lat))results.push(r);}}
  return results.slice(0,12);}
const validSg=p=>p&&Number.isFinite(+p.lat)&&Number.isFinite(+p.lng)&&+p.lat>=1.15&&+p.lat<=1.55&&+p.lng>=103.55&&+p.lng<=104.15;
function haversineKm(a,b){const R=6371,t=x=>x*Math.PI/180,dLa=t(b.lat-a.lat),dLo=t(b.lng-a.lng),h=Math.sin(dLa/2)**2+Math.cos(t(a.lat))*Math.cos(t(b.lat))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
function estimateRoute(s,e){const km=Math.round(haversineKm(s,e)*1.3*10)/10;
  return{geometry:[[s.lat,s.lng],[e.lat,e.lng]],distanceKm:km,etaMinutes:Math.max(1,Math.round(km/30*60)),source:'estimate'};}
function decodePolyline(str){if(!str)return[];const pts=[];let i=0,lat=0,lng=0;
  const read=()=>{let r=0,shift=0,b;do{if(i>=str.length)return null;b=str.charCodeAt(i++)-63;r|=(b&0x1f)<<shift;shift+=5;}while(b>=0x20);return(r&1)?~(r>>1):(r>>1);};
  while(i<str.length){const a=read(),b=read();if(a==null||b==null)return[];lat+=a;lng+=b;pts.push([lat/1e5,lng/1e5]);}
  return pts.filter(([la,ln])=>validSg({lat:la,lng:ln}));}
// Road route + ETA from OneMap when token set; honest labelled estimate otherwise.
async function driveRoute(start,end){const s={lat:+start?.lat,lng:+start?.lng},e={lat:+end?.lat,lng:+end?.lng};
  if(!validSg(s)||!validSg(e))return null;
  try{const token=await getToken();
    if(token){const url=`https://www.onemap.gov.sg/api/public/routingsvc/route?start=${s.lat},${s.lng}&end=${e.lat},${e.lng}&routeType=drive`;
      const r=await fetch(url,{headers:{'User-Agent':UA,Authorization:token},signal:AbortSignal.timeout(6000)});
      if(r.ok){const d=await r.json(),g=decodePolyline(d.route_geometry),dist=Number(d.route_summary?.total_distance),time=Number(d.route_summary?.total_time);
        if(g.length>=2&&Number.isFinite(dist)&&Number.isFinite(time))
          return{geometry:g,distanceKm:Math.round(dist/100)/10,etaMinutes:Math.max(1,Math.round(time/60)),source:'onemap'};}}
  }catch{}
  return estimateRoute(s,e);}
module.exports={searchAddress,driveRoute,validSg,expand,_test:{decodePolyline,estimateRoute}};
