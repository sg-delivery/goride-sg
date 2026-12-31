// PDVL/TDVL check: signup validation, pending/expired/rejected gates, renewal reset.
// Approval required here (unlike flow.test.js demo bypass).
const assert=require('assert');process.env.PORT=4201;process.env.REQUIRE_DRIVER_APPROVAL='1';
delete process.env.SUPABASE_URL;delete process.env.SUPABASE_SECRET_KEY;
delete process.env.HITPAY_API_KEY;delete process.env.HITPAY_SALT;
const s=require('../server');const B='http://127.0.0.1:4201';
async function call(p,m='GET',tok,body){const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},body:body?JSON.stringify(body):undefined});return[r.status,await r.json()]}
(async()=>{await new Promise(r=>s.listen(4201,r));
 const base={name:'Driver',phone:'90000031',password:'1234567890',plate:'TEST2'};
 // signup validation: type, future expiry, OneMotoring Active declaration
 let[c1,e1]=await call('/api/driver/signup','POST',null,{...base,licence_expiry:'2099-12-31',licence_active_declared:true});
 assert(c1===400&&/PDVL or TDVL/.test(e1.error),'missing licence type rejected');
 let[c2,e2]=await call('/api/driver/signup','POST',null,{...base,licence_type:'PDVL',licence_expiry:'2020-01-01',licence_active_declared:true});
 assert(c2===400&&/already past/.test(e2.error),'past expiry rejected');
 let[c3,e3]=await call('/api/driver/signup','POST',null,{...base,licence_type:'PDVL',licence_expiry:'2099-12-31'});
 assert(c3===400&&/OneMotoring/.test(e3.error)&&e3.onemotoring_url.includes('onemotoring.lta.gov.sg'),'no declaration rejected');
 let[c4,d]=await call('/api/driver/signup','POST',null,{...base,licence_type:'PDVL',licence_expiry:'2099-12-31',licence_active_declared:true});
 assert(c4===200&&d.licence.status==='pending'&&d.can_take_jobs===false,'valid signup is pending, not approved');
 // pending block: me + jobs + accept
 let[,me]=await call('/api/driver/me','GET',d.token);
 assert(me.licence.type==='PDVL'&&me.licence.expiry==='2099-12-31'&&/Waiting admin PDVL\/TDVL check/.test(me.gate_reason));
 let[cj,ej]=await call('/api/driver/jobs','GET',d.token);
 assert(cj===403&&/Waiting admin/.test(ej.error),'pending driver blocked from jobs');
 let[ca]=await call('/api/driver/rides/whatever/accept','POST',d.token);assert(ca===403,'pending driver blocked from accept');
 // renewal: declaration still required, then resets to pending + unapproved
 let[cr0]=await call('/api/driver/licence','POST',d.token,{licence_type:'TDVL',licence_expiry:'2099-06-30'});
 assert(cr0===400,'renewal without declaration rejected');
 let[cr,ren]=await call('/api/driver/licence','POST',d.token,{licence_type:'TDVL',licence_expiry:'2099-06-30',licence_active_declared:true});
 assert(cr===200&&ren.licence.type==='TDVL'&&ren.licence.expiry==='2099-06-30'&&ren.licence.status==='pending'&&ren.user.approved===false&&ren.can_take_jobs===false,'renewal resets to pending');
 let[cj2]=await call('/api/driver/jobs','GET',d.token);assert(cj2===403,'renewed driver blocked until admin re-check');
 // gate rules that need an admin-set record (unit-level via exported helper)
 const gate=s._test.licenceGateFor;
 assert(gate({approved:true,licence_type:'PDVL',licence_expiry:'2099-12-31',licence_status:'active'}).ok,'approved + future expiry can take jobs');
 const expired=gate({approved:true,licence_type:'PDVL',licence_expiry:'2020-01-01',licence_status:'active'});
 assert(!expired.ok&&expired.reason.startsWith('PDVL/TDVL expired — renew, check OneMotoring Active, then update expiry'),'expired block');
 const noExpiry=gate({approved:true,licence:'PDVL',licence_status:'active'});
 assert(!noExpiry.ok&&/expiry not recorded/.test(noExpiry.reason),'approved without expiry blocked');
 const rejected=gate({approved:false,licence_type:'PDVL',licence_expiry:'2099-12-31',licence_status:'rejected',licence_reject_reason:'OneMotoring shows lapsed'});
 assert(!rejected.ok&&rejected.reason.includes('OneMotoring shows lapsed'),'rejected shows reason');
 // old-schema fallback: type+expiry encoded in licence text parse back
 assert(gate({approved:true,licence:'TDVL exp 2099-12-31'}).ok,'licence text fallback parses');
 assert.deepStrictEqual(s._test.parseLicence({licence:'PDVL exp 2099-01-01',approved:false}).expiry,'2099-01-01');
 console.log('PASS licence: signup validation, pending/expired/rejected/no-expiry gates, renewal reset, text fallback');
 s.close();})().catch(e=>{console.error(e);process.exit(1)});
