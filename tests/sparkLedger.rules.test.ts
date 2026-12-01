import assert from 'node:assert/strict';
import {before,after,beforeEach,test} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,type RulesTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,updateDoc,writeBatch,serverTimestamp,type Firestore} from 'firebase/firestore';
import {sparkLedgerCall,sparkContributions} from '../src/lib/sparkLedger';
let env:RulesTestEnvironment;
before(async()=>{const[host,port]=process.env.FIRESTORE_EMULATOR_HOST!.split(':');env=await initializeTestEnvironment({projectId:'demo-pastorpro-sync',firestore:{host,port:+port,rules:readFileSync('firebase/church-ledger/firestore.rules','utf8')}});});
after(async()=>env?.cleanup());
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const [id,userRole]of [['t','churchTreasurer'],['p','districtPastor'],['a','missionAdmin'],['x','churchTreasurer']])await setDoc(doc(db,'users',id),{userRole,role:'user',isAdmin:false,mission:id==='x'?'foreign':'m',district:'d',isApproved:true,isActive:true,onboardingCompleted:true,missionId:id==='x'?'foreign':'m',districtId:'d',churchId:'c'});await setDoc(doc(db,'churches/c'),{missionId:'m',districtId:'d',treasurerId:'t'});await setDoc(doc(db,'districts/d'),{missionId:'m',pastorId:'p'});});});
const contexts=new Map<string,Firestore>();
const db=(uid:string)=>{if(!contexts.has(uid))contexts.set(uid,env.authenticatedContext(uid,{email_verified:true}).firestore() as unknown as Firestore);return contexts.get(uid)!;};
let seq=0;
const call=(uid:string,input:Record<string,unknown>)=>sparkLedgerCall(db(uid),uid,{churchId:'c',requestId:`op_${++seq}`,...input});
const receipt=(extra:Record<string,unknown>={})=>({action:'post',kind:'receipt',date:'2026-01-03',asset:'cash',fund:'offerings',tithe:10000,offerings:5000,other:0,...extra});
async function saved(path:string){let result:any;await env.withSecurityRulesDisabled(async c=>{result=(await getDoc(doc(c.firestore(),path))).data();});return result;}
test('Spark atomic receipts, idempotency, draft revisions, expenses, transfers, tithe remittances and balanced journal',async()=>{
 const input=receipt({requestId:'same'});await call('t',input);await call('t',input);
 assert.equal((await saved('churches/c/ledger_meta/control')).revision,1);
 await call('t',{action:'saveDraft',draftId:'draft',draftRevision:0,payload:{description:'draft'}});
 await assert.rejects(call('t',{action:'saveDraft',draftId:'draft',draftRevision:0,payload:{description:'stale'}}),/changed/);
 await call('t',receipt({tithe:0,offerings:1000,draftId:'draft',draftRevision:1}));
 await call('t',{action:'post',kind:'expense',date:'2026-01-04',asset:'cash',fund:'offerings',amount:2000});
 await call('t',{action:'post',kind:'transfer',date:'2026-01-04',asset:'cash',amount:3000});
 await call('t',{action:'post',kind:'remittance',date:'2026-01-04',asset:'bank',fund:'tithe',amount:3000});
 await assert.rejects(call('t',{action:'post',kind:'expense',date:'2026-01-04',fund:'tithe',amount:1}),/protected/);
 await assert.rejects(call('t',{action:'post',kind:'expense',date:'2026-01-04',fund:'offerings',amount:9000}),/overdraw/);
 const ledger:any=await call('t',{action:'read'});assert.equal(ledger.entries.length,5);assert.equal(ledger.drafts.length,0);
 for(const entry of ledger.entries)assert.equal(entry.lines.reduce((n:number,l:any)=>n+l.debit-l.credit,0),0);
 assert.deepEqual((await saved('churches/c/ledger_meta/control')).balances,{cash:11000,bank:0,tithe:7000,offerings:4000,other:0});
});
test('submit locks posting; pastor reviews in order, returns latest month, and correction is immutable',async()=>{
 await call('t',receipt({requestId:'original'}));
 await call('t',{action:'submit',month:'2026-01',revision:1});
 await assert.rejects(call('t',receipt()),/submitted/);
 await assert.rejects(call('t',{action:'review',month:'2026-01',revision:2}),/order/);
 await call('p',{action:'review',month:'2026-01',revision:2});
 await call('t',{action:'submit',month:'2026-02',revision:0});
 await call('p',{action:'review',month:'2026-02',revision:1});
 await assert.rejects(call('p',{action:'return',month:'2026-01',revision:3,note:'Fix'}),/later/);
 await call('p',{action:'return',month:'2026-02',revision:2,note:'Correction'});
 await call('t',{action:'reverse',entryId:'original',date:'2026-02-03',description:'Correction'});
 await assert.rejects(call('t',{action:'reverse',entryId:'original',date:'2026-02-03',description:'Again'}),/already/);
 assert.equal((await saved('churches/c/ledger_entries/original')).amount,15000);
 await assertFails(updateDoc(doc(db('t'),'churches/c/ledger_entries/original'),{amount:0}));
 assert.deepEqual((await saved('churches/c/ledger_meta/control')).balances,{cash:0,bank:0,tithe:0,offerings:0,other:0});
});
test('empty first month can be submitted/reviewed and subsequent reviews cannot skip months',async()=>{
 await call('t',{action:'submit',month:'2026-01',revision:0});await call('p',{action:'review',month:'2026-01',revision:1});
 await call('t',{action:'submit',month:'2026-03',revision:0});await assert.rejects(call('p',{action:'review',month:'2026-03',revision:1}),/order/);
});
test('rules reject forged money, isolated state edits, foreign accounts and pastor postings',async()=>{
 await call('t',receipt({requestId:'real'}));
 await assertFails(updateDoc(doc(db('t'),'churches/c/ledger_meta/control'),{balances:{cash:90000,bank:0,tithe:90000,offerings:0,other:0}}));
 await assert.rejects(call('x',receipt()),/assignment/);await assert.rejects(call('p',receipt()),/treasurer/);
 const entry=await saved('churches/c/ledger_entries/real');await assertFails(setDoc(doc(db('t'),'churches/c/ledger_entries/fake'),{...entry,id:'fake',createdAt:serverTimestamp(),sequence:2}));
 const control=await saved('churches/c/ledger_meta/control'),period=await saved('churches/c/ledger_periods/2026-01');
 const batch=writeBatch(db('t'));batch.set(doc(db('t'),'churches/c/ledger_entries/forged'),{...entry,id:'forged',sequence:2,delta:{cash:15000,bank:0,tithe:0,offerings:15000,other:0},createdAt:serverTimestamp()});
 batch.set(doc(db('t'),'churches/c/ledger_meta/control'),{...control,revision:2,lastOperation:'forged',balances:{cash:30000,bank:0,tithe:10000,offerings:20000,other:0},updatedAt:serverTimestamp()});
 batch.set(doc(db('t'),'churches/c/ledger_periods/2026-01'),{...period,revision:2,lastOperation:'forged',delta:{cash:30000,bank:0,tithe:10000,offerings:20000,other:0},updatedAt:serverTimestamp()});
 batch.set(doc(db('t'),'churches/c/ledger_events/forged'),{schemaVersion:2,action:'post',actorId:'t',at:serverTimestamp(),note:'',signature:'forged'});await assertFails(batch.commit());
});
test('mission contribution verification uses only submitted district pastor Borang B and persists unchanged history',async()=>{
 await call('t',receipt());
 const report={userId:'p',missionId:'m',districtId:'d',month:'2026-01-01T00:00:00.000',status:'submitted',tithe:70,offerings:30,pastorName:'Pastor'};
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'borang_b_reports/b'),report);await setDoc(doc(c.firestore(),'borang_b_reports/fake'),{...report,userId:'t',tithe:999});});
 const result:any=await sparkContributions(db('a'),'a',{missionId:'m',year:2026});assert.equal(result.tithe,7000);assert.equal(result.offerings,3000);assert.equal(result.issues.length,1);
 await assertFails(setDoc(doc(db('t'),'borang_contribution_verifications/forged'),{schemaVersion:2,source:report,missionId:'m',districtId:'d',verifiedRole:'districtPastor',verifiedAt:serverTimestamp(),verifiedBy:'t'}));
 await env.withSecurityRulesDisabled(async c=>{await updateDoc(doc(c.firestore(),'users/p'),{districtId:'elsewhere',isActive:false});});
 assert.equal((await sparkContributions(db('a'),'a',{missionId:'m',year:2026})).tithe,7000);
 await env.withSecurityRulesDisabled(async c=>{await updateDoc(doc(c.firestore(),'borang_b_reports/b'),{tithe:80});});
 assert.equal((await sparkContributions(db('a'),'a',{missionId:'m',year:2026})).tithe,0);
});
test('mission financial report adds ministry statistics, YTD and a Stewardship cross-check scoped to the district',async()=>{
 const jan={userId:'p',missionId:'m',districtId:'d',month:'2026-01-01T00:00:00.000',status:'submitted',tithe:70,offerings:30,pastorName:'Pastor',baptisms:5,membersBeginning:100,membersEnd:103};
 const feb={...jan,month:'2026-02-01T00:00:00.000',tithe:40,offerings:20,baptisms:2};
 await env.withSecurityRulesDisabled(async c=>{
  await setDoc(doc(c.firestore(),'borang_b_reports/jan'),jan);
  await setDoc(doc(c.firestore(),'borang_b_reports/feb'),feb);
  await setDoc(doc(c.firestore(),'quarterly_department_reports/stew'),{missionId:'m',districtId:'d',churchId:'c',year:2026,quarter:1,departmentKey:'penatalayanan',status:'submitted',submittedBy:'t',
   values:{months:[{titheAmount:70,offeringAmount:30,titheGivers:10,systematicGivers:5},{titheAmount:0,offeringAmount:0},{titheAmount:0,offeringAmount:0}]}});
 });
 const monthly:any=await sparkContributions(db('a'),'a',{missionId:'m',year:2026,month:1});
 assert.equal(monthly.tithe,7000);assert.equal(monthly.baptisms,5);assert.equal(monthly.membersBeginning,100);assert.equal(monthly.membersEnd,103);
 assert.equal(monthly.byDistrict.d.tithe,7000);assert.equal(monthly.byDistrict.d.baptisms,5);assert.equal(monthly.byDistrict.d.reportCount,1);
 assert.ok(monthly.stewardship);assert.equal(monthly.stewardship.byDistrict.d.tithe,7000);assert.equal(monthly.stewardship.byDistrict.d.offerings,3000);
 const ytd:any=await sparkContributions(db('a'),'a',{missionId:'m',year:2026,uptoMonth:2});
 assert.equal(ytd.tithe,11000);assert.equal(ytd.baptisms,7);assert.equal(ytd.stewardship,undefined);
});
test('concurrent expenses cannot overspend and old postings cannot be replayed',async()=>{
 await call('t',receipt({requestId:'first'}));
 const results=await Promise.allSettled([call('t',{action:'post',kind:'expense',date:'2026-01-04',amount:4000,fund:'offerings'}),call('t',{action:'post',kind:'expense',date:'2026-01-04',amount:4000,fund:'offerings'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await saved('churches/c/ledger_meta/control')).balances.offerings,1000);
 const control=await saved('churches/c/ledger_meta/control'),period=await saved('churches/c/ledger_periods/2026-01');
 const batch=writeBatch(db('t'));batch.set(doc(db('t'),'churches/c/ledger_meta/control'),{...control,lastOperation:'first',lastAction:'post',revision:control.revision+1,balances:{cash:26000,bank:0,tithe:20000,offerings:6000,other:0},updatedAt:serverTimestamp()});batch.set(doc(db('t'),'churches/c/ledger_periods/2026-01'),{...period,lastOperation:'first',revision:period.revision+1,delta:{cash:26000,bank:0,tithe:20000,offerings:6000,other:0},updatedAt:serverTimestamp()});await assertFails(batch.commit());
 await assertFails(updateDoc(doc(db('t'),'churches/c/ledger_entries/first'),{reversedBy:'invented',reversedAt:serverTimestamp()}));
});
test('complete valid-looking forged batches still reject pastor/foreign/inactive actors',async()=>{
 await call('t',receipt({requestId:'seed'}));
 const entry=await saved('churches/c/ledger_entries/seed'),control=await saved('churches/c/ledger_meta/control'),period=await saved('churches/c/ledger_periods/2026-01');
 for(const actor of ['p','x','t']){
  if(actor==='t')await env.withSecurityRulesDisabled(async c=>{await updateDoc(doc(c.firestore(),'users/t'),{isActive:false});});
  const key=`forged_${actor}`,database=db(actor),delta={cash:30000,bank:0,tithe:20000,offerings:10000,other:0},batch=writeBatch(database);
  batch.set(doc(database,`churches/c/ledger_entries/${key}`),{...entry,id:key,sequence:2,createdBy:actor,createdAt:serverTimestamp()});
  batch.set(doc(database,'churches/c/ledger_meta/control'),{...control,lastOperation:key,revision:2,balances:delta,actorId:actor,updatedAt:serverTimestamp()});
  batch.set(doc(database,'churches/c/ledger_periods/2026-01'),{...period,lastOperation:key,revision:2,delta,updatedAt:serverTimestamp()});await assertFails(batch.commit());
 }
});
test('expired mission blocks new postings while review and reversal corrections remain possible',async()=>{
 await call('t',receipt({requestId:'before_expiry'}));
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'mission_licenses/m'),{status:'expired'});});
 await assert.rejects(call('t',receipt()));
 await call('t',{action:'reverse',entryId:'before_expiry',date:'2026-01-05',description:'Correct wrong collection'});
 await call('t',{action:'submit',month:'2026-01',revision:2});await call('p',{action:'review',month:'2026-01',revision:3});
 assert.equal((await saved('churches/c/ledger_meta/control')).balances.cash,0);
});
