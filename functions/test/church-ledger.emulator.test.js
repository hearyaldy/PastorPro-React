import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { churchLedgerHandler, missionContributionsHandler } from '../church-ledger.js';
let db; const project='demo-pastorpro-sync';
const request=(uid,data)=>({auth:{uid,token:{email_verified:true}},data});
const call=(uid,data)=>churchLedgerHandler(request(uid,{churchId:'c',...data}));
const post=(requestId,extra={})=>({action:'post',requestId,kind:'receipt',date:'2026-11-28',tithe:10000,offerings:5000,...extra});
before(()=>{assert.ok(process.env.FIRESTORE_EMULATOR_HOST);initializeApp({projectId:project});db=getFirestore();});
beforeEach(async()=>{
 await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/(default)/documents`,{method:'DELETE'});
 const seed={'church_ledger_release/config':{enabled:true,schemaVersion:1},'users/t':{userRole:'churchTreasurer',mission:'m',churchId:'c'},'users/p':{userRole:'districtPastor',mission:'m',district:'d'},'users/other':{userRole:'districtPastor',mission:'m',district:'foreign'},'users/manager':{userRole:'missionAdmin',mission:'m'},'churches/c':{missionId:'m',districtId:'d',name:'Church',treasurerId:'t'},'districts/d':{missionId:'m',pastorId:'p'},'missions/m':{name:'Mission',code:'M'}};
 for(const[path,data]of Object.entries(seed))await db.doc(path).set({...data,isActive:true,isApproved:true});
});
test('posting is idempotent, balanced, rejects overdrafts and prevents unauthorized ledger edits',async()=>{
 const input=post('one');await call('t',input);await call('t',input);
 await assert.rejects(call('t',post('one',{tithe:20000})),e=>e.code==='already-exists');
 await assert.rejects(call('p',post('two')),e=>e.code==='permission-denied');
 await assert.rejects(call('other',{action:'read'}),e=>e.code==='permission-denied');
 await assert.rejects(call('manager',{action:'read'}),e=>e.code==='permission-denied');
 await assert.rejects(call('t',post('expense',{kind:'expense',fund:'tithe',amount:100})),e=>e.code==='failed-precondition');
 await assert.rejects(call('t',post('overdraft',{kind:'expense',fund:'offerings',amount:6000})),e=>e.code==='failed-precondition');
 await call('t',post('transfer',{kind:'transfer',amount:5000}));
 const result=await call('t',{action:'read'});assert.equal(result.entries.length,2);
 assert.equal(result.entries.reduce((n,e)=>n+e.lines.reduce((s,l)=>s+l.debit-l.credit,0),0),0);
});
test('submitted periods lock posting; pastor can return, treasurer correct and pastor close',async()=>{
 await call('t',post('receipt'));
 await call('t',{action:'submit',requestId:'submit',month:'2026-11',revision:1});
 await assert.rejects(call('t',post('blocked')),e=>e.code==='failed-precondition');
 await assert.rejects(call('t',{action:'review',requestId:'self',month:'2026-11',revision:2}),e=>e.code==='permission-denied');
 await call('p',{action:'return',requestId:'return',month:'2026-11',revision:2,note:'Correct the collection'});
 await call('t',{action:'reverse',requestId:'reverse',entryId:'receipt',date:'2026-11-28',description:'Wrong collection'});
 await call('t',post('correct',{tithe:9000}));
 const result=await call('p',{action:'read'});assert.equal(result.entries.length,3);
 await call('t',{action:'submit',requestId:'resubmit',month:'2026-11',revision:5});
 await call('p',{action:'review',requestId:'review',month:'2026-11',revision:6,note:'Verified'});
 assert.equal((await call('t',{action:'read'})).periods[0].status,'reviewed');
 await assert.rejects(call('p',{action:'return',requestId:'stale',month:'2026-11',revision:6,note:'Reopen'}),e=>e.code==='aborted');
});
test('mission contributions use only verified submitted district pastor Borang B and never ledger/manual finance',async()=>{
 await call('t',post('ledger-receipt'));
 await db.doc('financial_reports/legacy').set({missionId:'m',tithe:99999,offerings:99999});
 const raw={missionId:'m',districtId:'d',year:2026,month:11,status:'submitted',tithe:100,offerings:50};
 await db.doc('borang_b_reports/pastor').set({...raw,userId:'p'});
 await db.doc('borang_b_reports/treasurer').set({...raw,userId:'t',userRole:'districtPastor',tithe:999});
 await db.doc('borang_b_reports/draft').set({...raw,userId:'p',status:'draft',tithe:999});
 const result=await missionContributionsHandler(request('manager',{missionId:'m',year:2026,month:11}));
 assert.equal(result.tithe,10000);assert.equal(result.offerings,5000);assert.equal(result.reports.length,1);assert.equal(result.issues.length,1);
 await assert.rejects(missionContributionsHandler(request('t',{missionId:'m',year:2026})),e=>e.code==='permission-denied');
 await db.doc('borang_b_reports/duplicate').set({...raw,userId:'p'});
 assert.equal((await missionContributionsHandler(request('manager',{missionId:'m',year:2026}))).reports.length,0);
});

test('verified historical Borang contributions survive later pastor reassignment without trusting edits',async()=>{
 const raw={missionId:'m',districtId:'d',year:2026,month:11,status:'submitted',tithe:100,offerings:50,userId:'p'};
 await db.doc('borang_b_reports/historical').set(raw);
 assert.equal((await missionContributionsHandler(request('manager',{missionId:'m',year:2026}))).tithe,10000);
 await db.doc('users/p').update({district:'other'}); await db.doc('districts/d').update({pastorId:'other'});
 assert.equal((await missionContributionsHandler(request('manager',{missionId:'m',year:2026}))).tithe,10000);
 await db.doc('borang_b_reports/historical').update({tithe:900});
 assert.equal((await missionContributionsHandler(request('manager',{missionId:'m',year:2026}))).tithe,0);
});

test('cloud drafts are versioned, private to the treasurer workflow, and consumed on posting',async()=>{
 const payload={kind:'receipt',date:'2026-11-28',asset:'cash',fund:'offerings',tithe:'100',offerings:'50',other:'',amount:'',description:'Draft',reference:'Draft reference',receiptUrl:'',category:'Sabbath'};
 await call('t',{action:'saveDraft',requestId:'save-draft',draftId:'draft',draftRevision:0,payload});
 assert.equal((await call('t',{action:'read'})).drafts.length,1);
 assert.equal((await call('p',{action:'read'})).drafts.length,0);
 await assert.rejects(call('t',{action:'saveDraft',requestId:'stale-draft',draftId:'draft',draftRevision:0,payload}),e=>e.code==='aborted');
 await call('t',post('posted-draft',{draftId:'draft',draftRevision:1,category:'Sabbath'}));
 assert.equal((await call('t',{action:'read'})).drafts.length,0);
});
test('release activation is server controlled and later reviewed periods protect earlier balances',async()=>{
 await db.doc('church_ledger_release/config').delete();
 await assert.rejects(call('t',{action:'read'}),e=>e.code==='failed-precondition');
 await db.doc('church_ledger_release/config').set({enabled:true,schemaVersion:1});
 await call('t',post('opening',{kind:'opening',date:'2026-01-01',amount:5000,fund:'offerings'}));
 await call('t',post('november'));
 await call('t',{action:'submit',requestId:'submit-nov',month:'2026-11',revision:1});
 await call('p',{action:'review',requestId:'close-nov',month:'2026-11',revision:2});
 await assert.rejects(call('t',post('earlier',{date:'2026-10-01'})),e=>e.code==='failed-precondition');
});
