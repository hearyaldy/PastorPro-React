import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';
let env: RulesTestEnvironment;
before(async()=>{if(!process.env.FIRESTORE_EMULATOR_HOST)throw Error('Demo emulator required');const[host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');env=await initializeTestEnvironment({projectId:'demo-pastorpro-sync',firestore:{host,port:Number(port),rules:readFileSync('firebase/church-ledger/firestore.rules','utf8')}});await env.withSecurityRulesDisabled(async c=>{for(const[id,role]of [['t','churchTreasurer'],['p','districtPastor'],['a','admin'],['pending','user']])await setDoc(doc(c.firestore(),'users',id),{userRole:role,role:'user',isAdmin:false,isApproved:id!=='pending',isActive:true,onboardingCompleted:id!=='pending',mission:'m',district:'d',churchId:'c'});await setDoc(doc(c.firestore(),'borang_b_reports/old'),{userId:'t',missionId:'m',districtId:'d'});await setDoc(doc(c.firestore(),'financial_reports/history'),{submittedBy:'t',churchId:'c',missionId:'m'});});});
after(async()=>env?.cleanup());
const db=(uid:string)=>env.authenticatedContext(uid,{email_verified:true}).firestore();
test('treasurer cannot read/write Borang B or write old financial reports, but history remains readable',async()=>{
 await assertFails(getDoc(doc(db('t'),'borang_b_reports/old')));
 await assertFails(setDoc(doc(db('t'),'borang_b_reports/new'),{userId:'t',missionId:'m'}));
 await assertFails(updateDoc(doc(db('t'),'borang_b_reports/old'),{remarks:'Changed'}));
 await assertSucceeds(getDoc(doc(db('t'),'financial_reports/history')));
 await assertFails(updateDoc(doc(db('t'),'financial_reports/history'),{tithe:100}));
 await assertSucceeds(setDoc(doc(db('p'),'borang_b_reports/pastor'),{userId:'p',missionId:'m',districtId:'d'}));
});
test('approved users cannot forge roles/assignments and ordinary profile edits still work',async()=>{
 for(const change of [{userRole:'districtPastor'},{role:'Mission Admin'},{mission:'foreign'},{district:'other'},{churchId:'other'},{isApproved:false},{isActive:false},{approvalStatus:'approved'}]) await assertFails(updateDoc(doc(db('t'),'users/t'),change));
 await assertSucceeds(updateDoc(doc(db('t'),'users/t'),{displayName:'Treasurer Updated'}));
 await assertSucceeds(updateDoc(doc(db('pending'),'users/pending'),{userRole:'districtPastor',mission:'m',district:'d'}));
 await assertFails(updateDoc(doc(db('pending'),'users/pending'),{userRole:'missionAdmin'}));
 await assertFails(updateDoc(doc(db('pending'),'users/pending'),{userRole:'districtPastor',role:'Admin'}));
 await assertFails(updateDoc(doc(db('pending'),'users/pending'),{userRole:'churchTreasurer',roleTitle:'Mission President'}));
 await assertSucceeds(updateDoc(doc(db('a'),'users/t'),{churchId:'reassigned'}));
});
test('direct ledger writes cannot bypass balanced posting/review service',async()=>{
 await assertFails(setDoc(doc(db('t'),'churches/c/ledger_entries/forged'),{amount:999999}));
 await assertFails(setDoc(doc(db('p'),'churches/c/ledger_periods/2026-11'),{status:'reviewed'}));
 await assertFails(setDoc(doc(db('t'),'borang_contribution_verifications/fake'),{verifiedRole:'districtPastor'}));
 await assertFails(setDoc(doc(db('t'),'church_ledger_release/config'),{enabled:true,schemaVersion:1}));
});
