import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journal, ledgerSummary, ledgerAccess } from '../church-ledger.js';
test('receipts, transfers and expenses balance without creating duplicate collections', () => {
 const receipt = { ...journal({ kind: 'receipt', tithe: 10000, offerings: 5000 }), date: '2026-11-28' };
 const transfer = { ...journal({ kind: 'transfer', asset: 'cash', amount: 5000 }), date: '2026-11-28' };
 const expense = { ...journal({ kind: 'expense', fund: 'offerings', amount: 2000 }), date: '2026-11-28' };
 for (const entry of [receipt, transfer, expense]) assert.equal(entry.lines.reduce((n,l)=>n+l.debit-l.credit,0),0);
 const totals = ledgerSummary([receipt,transfer,expense], '2026-11-01','2026-11-31');
 assert.equal(totals.receipts,15000); assert.equal(totals.closing.cash,8000); assert.equal(totals.closing.bank,5000); assert.equal(totals.movements.expenses,2000);
 const next = ledgerSummary([receipt,transfer,expense], '2026-12-01','2026-12-31'); assert.equal(next.opening.cash,8000); assert.equal(next.receipts,0);
});
test('tithe is protected and invalid/unbalanced amounts cannot enter journals', () => {
 for (const input of [{kind:'expense',fund:'tithe',amount:100},{kind:'receipt',tithe:-1},{kind:'receipt',tithe:1.5},{kind:'receipt',tithe:NaN},{kind:'receipt',tithe:0},{kind:'transfer',asset:'foreign',amount:100}]) assert.throws(()=>journal(input));
});
test('ledger authority ignores display flags and enforces church/district assignments', () => {
 const church={id:'c',missionId:'m',districtId:'d',treasurerId:'t'}, base={mission:'m',isActive:true,isApproved:true};
 assert.equal(ledgerAccess({...base,userRole:'churchTreasurer',churchId:'c'},'t',church,{}).treasurer,true);
 assert.equal(ledgerAccess({...base,userRole:'churchTreasurer',churchId:'foreign'},'foreign',church,{}).treasurer,false);
 assert.equal(ledgerAccess({...base,userRole:'districtPastor',district:'d'},'p',church,{pastorId:'p'}).pastor,true);
 assert.equal(ledgerAccess({...base,userRole:'user',isAdmin:true,roleTitle:'Super Admin'},'p',church,{}).support,false);
 assert.equal(ledgerAccess({...base,userRole:'districtPastor',district:'d',isApproved:false},'p',church,{}).pastor,false);
});
