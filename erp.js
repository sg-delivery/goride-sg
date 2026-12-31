// Automatic ERP detection for GoRide, adapted from SG Delivery driver erp.js.
// Real LTA data copied to data/ (71 gantries with coordinates, rates effective
// 23 Nov 2026; refresh due Jan 2027). GoRide vehicles are cars = 1.0x.
// Detection: segment between two driver GPS fixes passes within 40 m of a
// gantry midpoint, only while ride status is 'started', weekday charging
// bands in SGT, never Sat/Sun/public holiday, one charge per gantry per ride.
// POLICY TO CONFIRM with Jayson before charging passengers: recommendation is
// same as SG Delivery — ERP added on top of fare, 100% to driver, never split.
// Until he confirms, charges are recorded/shown only (see README).
'use strict';
const fs=require('fs'),path=require('path');
const load=n=>JSON.parse(fs.readFileSync(path.join(__dirname,'data',n),'utf8'));
const gantriesData=load('erp-gantries.json'),ratesData=load('erp-rates.json');
const GANTRIES=(gantriesData.gantries||[]).filter(g=>Number.isFinite(g.lat)&&Number.isFinite(g.lng));
const GROUPS=ratesData.groups||{};
const HOLIDAYS=new Set(Object.values(ratesData.public_holidays||{}).flat().map(h=>h&&h.date).filter(Boolean));
const THRESHOLD_M=40,MAX_CAR_CENTS=500;
function sgtParts(ms){const d=new Date(ms+8*3600*1000),pad=n=>String(n).padStart(2,'0');
  return{date:`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`,day:d.getUTCDay(),minutes:d.getUTCHours()*60+d.getUTCMinutes()};}
function carRateCentsAt(groupId,atMs){const g=GROUPS[groupId];if(!g||g.charging===false)return null;
  const{date,day,minutes}=sgtParts(atMs);if(day===0||day===6||HOLIDAYS.has(date))return null;
  for(const band of g.weekday||[]){const[sH,sM]=band.start.split(':').map(Number),[eH,eM]=band.end.split(':').map(Number);
    if(minutes>=sH*60+sM&&minutes<eH*60+eM)return Math.min(band.car_cents,MAX_CAR_CENTS);}
  return null;}
function toMeters(lat,lng,refLat){const R=6371000,t=x=>x*Math.PI/180;return[R*t(lng)*Math.cos(t(refLat)),R*t(lat)];}
function pointToSegmentM(p,a,b){const ref=(a.lat+b.lat)/2,[px,py]=toMeters(p.lat,p.lng,ref),[ax,ay]=toMeters(a.lat,a.lng,ref),[bx,by]=toMeters(b.lat,b.lng,ref);
  const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;let t=len?((px-ax)*dx+(py-ay)*dy)/len:0;t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));}
// Pure: prevFix/currFix {lat,lng}, alreadyCharged = array of gantry_ids.
function detectErpCharges({prevFix,currFix,status,alreadyCharged,at}){if(status!=='started'||!prevFix||!currFix)return[];
  if(![prevFix,currFix].every(f=>Number.isFinite(f.lat)&&Number.isFinite(f.lng)))return[];
  const atMs=at instanceof Date?at.getTime():(Number(at)||Date.now());
  const seen=new Set(alreadyCharged||[]),out=[];
  for(const g of GANTRIES){if(seen.has(g.id))continue;
    if(pointToSegmentM({lat:g.lat,lng:g.lng},prevFix,currFix)>THRESHOLD_M)continue;
    const cents=carRateCentsAt(g.group,atMs);if(!cents)continue;
    seen.add(g.id);out.push({gantry_id:g.id,gantry_name:g.name,rate_group:g.group,
      crossed_at:new Date(atMs).toISOString(),amount_cents:cents,source:'auto'});}
  return out;}
module.exports={detectErpCharges,carRateCentsAt,pointToSegmentM,GANTRY_COUNT:GANTRIES.length,_test:{GANTRIES}};
