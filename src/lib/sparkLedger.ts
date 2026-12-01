import { collection, doc, getDocFromServer, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, setDoc, where, type Firestore } from 'firebase/firestore';
import { readUserProfile } from './userProfiles';
import { readBorangB, reportRevision, BORANG_B_SECTIONS } from './borangB';
import { readQuarterlyReport } from './reportViews';
import { departmentAnswers } from './departmentReports';
import type { LedgerData } from './churchLedger';
type Map5 = { cash:number; bank:number; tithe:number; offerings:number; other:number };
const zero = (): Map5 => ({cash:0,bank:0,tithe:0,offerings:0,other:0});
const plus = (a:Map5,b:Map5):Map5 => Object.fromEntries(Object.keys(zero()).map(key=>[key,a[key as keyof Map5]+b[key as keyof Map5]])) as Map5;
const positive = (v:Map5) => Object.values(v).every(value=>Number.isSafeInteger(value)&&value>=0&&value<=1e12)&&v.cash+v.bank===v.tithe+v.offerings+v.other;
const failure = (message:string):never => { throw new Error(message); };
const key = (value:unknown):string => typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)?value:failure('A valid record reference is required.');
const cents = (value:unknown):number => typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=1e11?value:failure('Enter valid non-negative amounts in cents.');
const text = (value:unknown,max=1000):string => typeof value==='string'&&value.length<=max?value:failure('Text is missing or too long.');
const monthOf = (date:string)=>date.slice(0,7);
const validMonth = (value:unknown):string=> typeof value==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(value)?value:failure('Choose a valid reporting month.');
const nextMonth = (month:string) => {const date=new Date(`${month}-01T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+1);return date.toISOString().slice(0,7);};
const dateValue=(value:unknown):string=>{const result=text(value,10);if(!/^20\d\d-\d\d-\d\d$/.test(result)||!Number.isFinite(Date.parse(`${result}T00:00:00Z`))||new Date(`${result}T00:00:00Z`).toISOString().slice(0,10)!==result)failure('Choose a valid transaction date.');return result;};
const baseControl=()=>({schemaVersion:2,revision:0,balances:zero(),closedBalances:zero(),startMonth:'',startDate:'',nextReviewMonth:'',maxReviewedMonth:'',openingClosed:false});
const basePeriod=()=>({schemaVersion:2,revision:0,status:'open',delta:zero(),openingBalances:zero(),closingBalances:zero(),prevReviewedMonth:'',submittedBy:'',reviewedBy:'',note:''});
function lines(delta:Map5) {return Object.entries(delta).filter(([,n])=>n!==0).map(([account,n])=>({account:['cash','bank'].includes(account)?account:`fund:${account}`,debit:['cash','bank'].includes(account)?Math.max(n,0):Math.max(-n,0),credit:['cash','bank'].includes(account)?Math.max(-n,0):Math.max(n,0)}));}
export function sparkJournal(input:Record<string,unknown>) {
 const kind=String(input.kind),asset=String(input.asset||'cash'),fund=String(input.fund||'offerings'),delta=zero(),receipt={tithe:0,offerings:0,other:0};let amount=0;
 if(!['cash','bank'].includes(asset)||!['tithe','offerings','other'].includes(fund))failure('Choose a valid account and fund.');
 if(kind==='receipt') {for(const k of ['tithe','offerings','other'] as const){receipt[k]=cents(input[k]??0);delta[k]=receipt[k];}amount=receipt.tithe+receipt.offerings+receipt.other;delta[asset as 'cash'|'bank']=amount;}
 else {amount=cents(input.amount);if(kind==='expense'||kind==='remittance'){if(kind==='expense'&&fund==='tithe')failure('Tithe is protected. Use offerings/other funds for ordinary expenses.');delta[asset as 'cash'|'bank']=-amount;delta[fund as 'tithe'|'offerings'|'other']=-amount;}
 else if(kind==='transfer'){delta[asset as 'cash'|'bank']=-amount;delta[asset==='cash'?'bank':'cash']=amount;}
 else if(kind==='opening'){delta[asset as 'cash'|'bank']=amount;delta[fund as 'tithe'|'offerings'|'other']=amount;}
 else failure('Choose a valid transaction type.');}
 if(!amount||amount>1e11)failure('Enter a positive transaction amount.');return {kind,asset,fund,amount,delta,receipt};
}
async function actor(db:Firestore,uid:string) {const snapshot=await getDocFromServer(doc(db,'users',uid));if(!snapshot.exists())failure('Your account profile is missing.');const raw=snapshot.data()!,profile=readUserProfile(uid,raw);if(!profile.isActive)failure('An active approved account is required.');return {raw,profile};}
async function context(db:Firestore,uid:string,churchId:string) {
 const who=await actor(db,uid),churchSnapshot=await getDocFromServer(doc(db,'churches',churchId));if(!churchSnapshot.exists())failure('Church not found.');const church=churchSnapshot.data()!;
 const district=church.districtId?(await getDocFromServer(doc(db,'districts',church.districtId))).data():null;
 const owner=district?.pastorId||district?.districtPastorId||'';
 const access={support:['admin','super_admin'].includes(who.profile.userRole),treasurer:who.profile.userRole==='church_treasurer'&&who.profile.missionId===church.missionId&&(church.treasurerId===uid||!church.treasurerId&&who.profile.churchId===churchId),pastor:who.profile.userRole==='district_pastor'&&who.profile.missionId===church.missionId&&(owner===uid||!owner&&who.profile.districtId===church.districtId)};
 if(!Object.values(access).some(Boolean))failure('This church ledger is outside your assignment.');return {...who,church,access};
}
export async function sparkLedgerCall(db:Firestore,uid:string,input:Record<string,unknown>,name='churchLedger'):Promise<unknown> {
 if(name==='missionContributions')return sparkContributions(db,uid,input);
 const churchId=key(input.churchId),ctx=await context(db,uid,churchId),path=`churches/${churchId}`,book=collection(db,`${path}/ledger_entries`),periods=collection(db,`${path}/ledger_periods`),controlRef=doc(db,`${path}/ledger_meta/control`);
 if(input.action==='read') {
  const [entries,statements,drafts,control]=await Promise.all([getDocsFromServer(query(book,orderBy('date'),limit(5001))),getDocsFromServer(periods),ctx.access.treasurer?getDocsFromServer(collection(db,`${path}/ledger_drafts`)):null,getDocFromServer(controlRef)]);
  if(entries.size>5000)failure('This ledger needs an archive before full-history reports can be generated.');
  if(control.exists()&&control.data().schemaVersion!==2)failure('This ledger uses a different format. Contact your administrator before proceeding.');
  return {access:ctx.access,nextReviewMonth:control.data()?.nextReviewMonth||'',maxReviewedMonth:control.data()?.maxReviewedMonth||'',entries:entries.docs.map(item=>{const raw=item.data();if(raw.schemaVersion!==2)failure('Incompatible ledger entry format. No partial totals are shown.');return {...raw,id:item.id,lines:lines(raw.delta),createdAt:raw.createdAt?.toDate?.().toISOString()||''};}),periods:statements.docs.map(item=>({...item.data(),id:item.id})),drafts:drafts?.docs.map(item=>({id:item.id,payload:item.data().payload,revision:item.data().revision}))||[]} as LedgerData;
 }
 if(input.action==='saveDraft'||input.action==='deleteDraft') {
  if(!ctx.access.treasurer)failure('Only the assigned treasurer can manage transaction drafts.');const ref=doc(db,`${path}/ledger_drafts`,key(input.draftId));
  await runTransaction(db,async tx=>{const current=await tx.get(ref);if((current.data()?.revision||0)!==(input.draftRevision||0))failure('The draft changed. Reload before editing.');if(input.action==='deleteDraft'){tx.delete(ref);return;}const payload=input.payload as Record<string,unknown>;const fields=['kind','date','asset','fund','tithe','offerings','other','amount','description','reference','receiptUrl','category'];const safe=Object.fromEntries(fields.map(k=>[k,text(payload?.[k]||'',k==='receiptUrl'?2048:1000)]));tx.set(ref,{schemaVersion:2,payload:safe,revision:(current.data()?.revision||0)+1,updatedBy:uid,updatedAt:serverTimestamp()});});return {saved:true};
 }
 const requestId=key(input.requestId),eventRef=doc(db,`${path}/${['post','reverse'].includes(String(input.action))?'ledger_entries':'ledger_events'}`,requestId),signature=reportRevision({input,uid});if(signature.length>10000)failure('Transaction request is too long.');
 await runTransaction(db,async tx=>{
  const [event,currentControl]=await Promise.all([tx.get(eventRef),tx.get(controlRef)]);
  if(event.exists()){if(event.data().signature!==signature)failure('This request reference was already used.');return;}
  const before={...baseControl(),...currentControl.data()},action=String(input.action),now=serverTimestamp();if(before.schemaVersion!==2)failure('Ledger format needs administrator review.');
  if(action==='post'||action==='reverse') {
   if(!ctx.access.treasurer)failure('Only the assigned church treasurer can post entries.');const date=dateValue(input.date),month=monthOf(date),periodRef=doc(periods,month),periodSnapshot=await tx.get(periodRef),p={...basePeriod(),...periodSnapshot.data()};
   if(!['open','returned'].includes(p.status)||month<=before.maxReviewedMonth)failure('This period is submitted or closed. Ask the pastor to return it first.');
   if(before.startDate&&date<before.startDate)failure('Transactions cannot precede the ledger start date.');
   let content:ReturnType<typeof sparkJournal>&{reverses:string;reversesKind:string;category?:string};let originalRef:ReturnType<typeof doc>|null=null;
   if(action==='reverse'){
    const originalId=key(input.entryId);originalRef=doc(book,originalId);const original=await tx.get(originalRef);
    if(!original.exists()||original.data().kind==='reversal'||original.data().reversedBy)failure('Choose a posted entry that has not already been reversed.');const raw=original.data()!;if(raw.schemaVersion!==2)failure('This entry cannot be reversed in this format.');
    content={...raw,kind:'reversal',reverses:originalId,reversesKind:raw.kind,delta:Object.fromEntries(Object.entries(raw.delta).map(([k,v])=>[k,Number(v)===0?0:-Number(v)])) as Map5} as typeof content;
   } else content={...sparkJournal(input),reverses:'',reversesKind:''};
   const description=text(input.description||''),reference=text(input.reference||'',120),receiptUrl=text(input.receiptUrl||'',2048);
   if(action==='reverse'&&!description.trim())failure('Enter a reason for the reversal.');
   if(receiptUrl){try{const parsed=new URL(receiptUrl);if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)failure('Use a cloud-hosted HTTP(S) receipt link without credentials.');}catch{failure('Enter a valid cloud receipt link.');}}
   const balances=plus(before.balances,content.delta);if(!positive(balances))failure('This entry would overdraw a cash/bank account or fund.');
   if(content.kind==='opening'&&before.startMonth&&(month!==before.startMonth||before.openingClosed&&(p.status!=='returned'||!description.trim())))failure('Opening corrections require the original opening month, a pastor return and a reason.');
   const savedDraft=input.draftId?await tx.get(doc(db,`${path}/ledger_drafts`,key(input.draftId))):null;if(savedDraft&&(!savedDraft.exists()||savedDraft.data()?.revision!==input.draftRevision))failure('The draft changed. Reload before posting.');
   const entry={...content,signature,schemaVersion:2,id:requestId,date,month,description,reference,receiptUrl,category:content.category||text(input.category||content.kind,80),churchId,districtId:ctx.church.districtId,missionId:ctx.church.missionId,currency:'MYR',sequence:before.revision+1,createdBy:uid,createdAt:now};
   const afterPeriod={...p,schemaVersion:2,month,revision:p.revision+1,delta:plus(p.delta,content.delta),lastOperation:requestId,updatedAt:now};
   const after={...before,schemaVersion:2,revision:before.revision+1,balances,startMonth:before.startMonth||month,startDate:before.startDate||date,nextReviewMonth:before.nextReviewMonth||month,openingClosed:before.openingClosed||content.kind!=='opening'&&content.reversesKind!=='opening',lastOperation:requestId,lastAction:action,month,actorId:uid,updatedAt:now};
   // Drop optional fields from an original journal copied into a reversal.
   const clean=Object.fromEntries(['signature','kind','asset','fund','amount','delta','receipt','reverses','reversesKind','schemaVersion','id','date','month','description','reference','receiptUrl','category','churchId','districtId','missionId','currency','sequence','createdBy','createdAt'].map(k=>[k,(entry as Record<string,unknown>)[k]]));
   tx.set(doc(book,requestId),clean);tx.set(periodRef,afterPeriod);tx.set(controlRef,after);if(originalRef)tx.update(originalRef,{reversedBy:requestId,reversedAt:now});if(savedDraft)tx.delete(savedDraft.ref);
  } else if(['submit','review','return'].includes(action)){
   const month=validMonth(input.month),ref=doc(periods,month),snapshot=await tx.get(ref),p={...basePeriod(),...snapshot.data()},note=text(input.note||'');
   if((input.revision||0)!==p.revision)failure('The period changed. Reload before continuing.');
   const after={...before,schemaVersion:2,revision:before.revision+1,startMonth:before.startMonth||month,startDate:before.startDate||`${month}-01`,nextReviewMonth:before.nextReviewMonth||month,lastOperation:requestId,lastAction:action,month,actorId:uid,updatedAt:now};
   const afterP={...p,schemaVersion:2,month,revision:p.revision+1,note,lastOperation:requestId,updatedAt:now};
   if(month<after.startMonth||month<=before.maxReviewedMonth&&!(action==='return'&&p.status==='reviewed'))failure('This month is outside the open ledger period.');
   if(action==='submit'){if(!ctx.access.treasurer||!['open','returned'].includes(p.status))failure('Only the treasurer can submit an open/returned month.');afterP.status='submitted';afterP.submittedBy=uid;}
   else if(action==='review'){if(!ctx.access.pastor||p.status!=='submitted'||month!==before.nextReviewMonth)failure(`Review months in order. Next month: ${before.nextReviewMonth||'not initialized'}.`);const closing=plus(before.closedBalances,p.delta);if(!positive(closing))failure('This month has an overdrawn closing balance/fund. Return it for correction.');afterP.status='reviewed';afterP.reviewedBy=uid;afterP.openingBalances=before.closedBalances;afterP.closingBalances=closing;afterP.prevReviewedMonth=before.maxReviewedMonth;after.maxReviewedMonth=month;after.nextReviewMonth=nextMonth(month);after.closedBalances=closing;}
   else {if(!ctx.access.pastor||!['submitted','reviewed'].includes(p.status)||!note.trim())failure('The district pastor must supply a reason to return/reopen a period.');if(p.status==='reviewed'){if(month!==before.maxReviewedMonth)failure('Reopen later reviewed months first.');after.maxReviewedMonth=p.prevReviewedMonth;after.nextReviewMonth=month;after.closedBalances=p.openingBalances;}afterP.status='returned';afterP.reviewedBy=uid;}
   tx.set(ref,afterP);tx.set(controlRef,after);
  }else failure('Unknown ledger action.');
  if(!['post','reverse'].includes(action))tx.set(eventRef,{schemaVersion:2,action,actorId:uid,at:now,note:String(input.note||input.description||''),signature});
 });return {saved:true};
}
function source(raw:Record<string,unknown>){return {userId:raw.userId,missionId:raw.missionId,districtId:raw.districtId,month:raw.month,year:raw.year??null,tithe:raw.tithe??0,offerings:raw.offerings??0,status:raw.status};}

// Every Borang B statistic (financial and ministry) summed the same way: money
// fields in cents for precision, counts as plain integers. Both are already
// defined once in BORANG_B_SECTIONS, so there is nothing department-specific
// to hand-maintain here.
const MONEY_KEYS=['tithe','offerings'] as const;
const STAT_KEYS=BORANG_B_SECTIONS.flatMap(section=>section.fields.map(([fieldKey])=>fieldKey)).filter(fieldKey=>!(MONEY_KEYS as readonly string[]).includes(fieldKey));
const ALL_STAT_KEYS=[...MONEY_KEYS,...STAT_KEYS];
function emptyStats(){const result:Record<string,number>={};for(const k of ALL_STAT_KEYS)result[k]=0;return result;}
function addStats(target:Record<string,number>,report:Record<string,unknown>){
 for(const k of MONEY_KEYS)target[k]+=Math.round((Number(report[k])||0)*100);
 for(const k of STAT_KEYS)target[k]+=Math.max(0,Math.round(Number(report[k])||0));
}

// Stewardship (Penatalayanan) is the one cross-check the user wants: it is
// submitted per church, per quarter, independently of both the treasurer and
// Borang B, with a 3-month repeating group of titheAmount/offeringAmount.
// Summed per district (by the report's own denormalized districtId) for the
// single requested month, never for a full year/YTD call.
async function sparkStewardshipCheck(db:Firestore,missionId:string,districtId:string|undefined,year:number,month:number) {
 const quarter=(Math.floor((month-1)/3)+1) as 1|2|3|4,slot=(month-1)%3;
 const raw=await getDocsFromServer(query(collection(db,'quarterly_department_reports'),where('missionId','==',missionId),...(districtId?[where('districtId','==',districtId)]:[]),limit(5001)));
 if(raw.size>5000)return {byDistrict:{} as Record<string,{tithe:number;offerings:number;reportCount:number}>,issues:[{id:'',reason:'Reporting capacity reached for stewardship records.'}]};
 const byDistrict=new Map<string,{tithe:number;offerings:number;reportCount:number}>(),issues:{id:string;reason:string}[]=[];
 for(const item of raw.docs){
  const report=readQuarterlyReport(item.id,item.data());
  if(report.department!=='penatalayanan'||report.status!=='submitted'||report.year!==year||report.quarter!==quarter)continue;
  const months=departmentAnswers(report).months;
  const entry=Array.isArray(months)?months[slot] as Record<string,unknown>|undefined:undefined;
  if(!entry){issues.push({id:item.id,reason:'Stewardship report has no entry for this month.'});continue;}
  const d=String(report.districtId||''),bucket=byDistrict.get(d)||{tithe:0,offerings:0,reportCount:0};
  bucket.tithe+=Math.round((Number(entry.titheAmount)||0)*100);bucket.offerings+=Math.round((Number(entry.offeringAmount)||0)*100);bucket.reportCount++;
  byDistrict.set(d,bucket);
 }
 return {byDistrict:Object.fromEntries(byDistrict),issues};
}

export async function sparkContributions(db:Firestore,uid:string,input:Record<string,unknown>) {
 const who=await actor(db,uid),missionId=key(input.missionId),year=Number(input.year);
 const month=input.month===undefined?undefined:Number(input.month),uptoMonth=input.uptoMonth===undefined?undefined:Number(input.uptoMonth);
 const pastor=who.profile.userRole==='district_pastor';
 if(!Number.isInteger(year)||year<2000||year>2100
   ||month!==undefined&&(!Number.isInteger(month)||month<1||month>12)
   ||uptoMonth!==undefined&&(!Number.isInteger(uptoMonth)||uptoMonth<1||uptoMonth>12))failure('Choose a valid reporting year/month.');
 if(!['admin','super_admin','mission_admin','ministerial_secretary','officer','director','union_maum','district_pastor'].includes(who.profile.userRole))failure('Mission reporting access required.');
 const districtId=pastor?who.profile.districtId:input.districtId?key(input.districtId):undefined;if(pastor&&(!districtId||input.districtId&&input.districtId!==districtId))failure('A matching district assignment is required.');
 const rawReports=await getDocsFromServer(query(collection(db,'borang_b_reports'),where('missionId','==',missionId),...(districtId?[where('districtId','==',districtId)]:[]),limit(5001)));
 if(rawReports.size>5000)failure('Reporting capacity reached. Archive older data before generating a full total.');
 const cache=await getDocsFromServer(query(collection(db,'borang_contribution_verifications'),where('missionId','==',missionId),...(districtId?[where('districtId','==',districtId)]:[]),limit(5001)));
 if(cache.size>5000)failure('Verification archive required.');const cached=new Map(cache.docs.map(d=>[d.id,d.data()])),groups=new Map<string,Record<string,unknown>|null>(),issues:{id:string;reason:string}[]=[];
 for(const item of rawReports.docs){const raw=item.data(),report=readBorangB(item.id,raw);if(!report){if(raw.status==='submitted')issues.push({id:item.id,reason:'Invalid reporting period; excluded from totals.'});continue;}
  if(report.status!=='submitted'||report.year!==year)continue;
  if(month!==undefined?report.month!==month:uptoMonth!==undefined?report.month>uptoMonth:false)continue;
  const expected=source(raw),verification=cached.get(item.id);
  if(!(verification?.schemaVersion===2&&verification.verifiedRole==='districtPastor'&&reportRevision(verification.source)===reportRevision(expected))){try{await setDoc(doc(db,'borang_contribution_verifications',item.id),{schemaVersion:2,source:expected,missionId,districtId:report.districtId,verifiedRole:'districtPastor',verifiedAt:serverTimestamp(),verifiedBy:uid});}catch{issues.push({id:item.id,reason:'District pastor author/assignment could not be verified.'});continue;}}
  const group=`${report.userId}:${report.year}:${report.month}`;
  if(groups.has(group)){groups.set(group,null);issues.push({id:item.id,reason:'Multiple submitted forms for one pastor/month; excluded pending review.'});}
  else {const row=emptyStats();addStats(row,report as unknown as Record<string,unknown>);groups.set(group,{id:item.id,districtId:report.districtId,pastor:report.pastorName,year:report.year,month:report.month,...row});}
 }
 const reports=[...groups.values()].filter((r):r is Record<string,unknown>=>r!==null);
 const totals=emptyStats(),byDistrict=new Map<string,Record<string,number>>();
 for(const r of reports){
  for(const k of ALL_STAT_KEYS)totals[k]+=Number(r[k])||0;
  const d=String(r.districtId||''),bucket=byDistrict.get(d)||{...emptyStats(),reportCount:0};
  for(const k of ALL_STAT_KEYS)bucket[k]+=Number(r[k])||0;
  bucket.reportCount=(bucket.reportCount||0)+1;
  byDistrict.set(d,bucket);
 }
 return {source:'Submitted district pastor Borang B only',reports,issues,tithe:totals.tithe,offerings:totals.offerings,...totals,
  byDistrict:Object.fromEntries(byDistrict),
  stewardship:month!==undefined?await sparkStewardshipCheck(db,missionId,districtId,year,month):undefined};
}
