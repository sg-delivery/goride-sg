// HitPay hosted checkout (Card + PayNow, SGD), adapted from SG Delivery hitpay.js.
// Env only, Jayson pastes himself in Render: HITPAY_API_KEY, HITPAY_SALT.
// Both must be present or payments are DISABLED (safe state: server rejects
// Card/PayNow bookings, UI disables those options, Cash still works).
// No card number ever touches this server. Payment is only marked paid after
// re-fetching the payment request from HitPay server-side — redirect/webhook
// bodies are never trusted on their own.
const BASE=process.env.HITPAY_BASE||'https://api.hit-pay.com/v1';
const METHODS={Card:'card',PayNow:'paynow_online'};
const configured=()=>Boolean(process.env.HITPAY_API_KEY&&process.env.HITPAY_SALT);
async function hitpayFetch(path,opts={}){const r=await fetch(BASE+path,{method:opts.method||'GET',
  headers:{'X-BUSINESS-API-KEY':process.env.HITPAY_API_KEY,'X-Requested-With':'XMLHttpRequest','Content-Type':'application/json'},
  body:opts.body!==undefined?JSON.stringify(opts.body):undefined,signal:AbortSignal.timeout(15000)});
  const t=await r.text();let d;try{d=t?JSON.parse(t):null}catch{d=t}
  if(!r.ok)throw new Error((d&&(d.message||d.error))||`HitPay request failed (${r.status})`);
  return d;}
// amountCents = fare only. HitPay fee policy (who pays) TO CONFIRM with Jayson;
// no fee is added here until he decides.
async function createPaymentRequest({amountCents,reference,redirectUrl,method,name}){if(!configured())throw new Error('HitPay not set up');
  return hitpayFetch('/payment-requests',{method:'POST',body:{amount:(amountCents/100).toFixed(2),currency:'SGD',
    reference_number:reference,redirect_url:redirectUrl,payment_methods:[METHODS[method]||'card'],
    purpose:'GoRide SG ride',...(name?{name}:{})}});}
async function getPaymentRequest(id){if(!configured())throw new Error('HitPay not set up');
  return hitpayFetch(`/payment-requests/${encodeURIComponent(id)}`);}
// HitPay statuses seen in SG Delivery flow: completed = paid.
const isPaid=d=>Boolean(d)&&String(d.status||'').toLowerCase()==='completed';
module.exports={configured,createPaymentRequest,getPaymentRequest,isPaid,METHODS};
