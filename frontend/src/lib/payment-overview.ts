import type {Transfer} from '@/lib/api';
import type {RoomTransferRecord} from '@/lib/room-payment-schedule';
import {isOpenPayment,isDuePayment,paymentBucket} from './payment-state';

export type PaymentScope='mine'|'club';
export type PaymentFilter='all'|'outstanding'|'paid';
export type PaymentGroup='all'|'pay'|'receive';
export type PaymentStatusFilter='all'|NonNullable<Transfer['status']>;
export type PaymentAction='sent'|'received'|'not_received'|'record_paid';
export type PaymentControlState='enabled'|'not_started'|'unavailable';
export type PaymentOverviewQuery={
 filter:PaymentFilter;
 group:PaymentGroup;
 status:PaymentStatusFilter;
 search:string;
 from:string;
 to:string;
};

const statuses=new Set(['owed','paid','payer_claimed','not_received','legacy']);
const gameDayFormatter=new Intl.DateTimeFormat('en-CA',{
 year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Australia/Brisbane',
});

function dateValue(value:string|null){
 if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
 const date=new Date(value+'T00:00:00.000Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:'';
}

export function readPaymentOverviewQuery(params:{get:(name:string)=>string|null}):PaymentOverviewQuery{
 const requested=params.get('payments');
 const status=params.get('paymentStatus')||'';
 const group=params.get('paymentGroup');
 return {
  filter:requested==='all'||requested==='paid'?requested:'outstanding',
  group:group==='pay'||group==='receive'?group:'all',
  status:statuses.has(status)?status as PaymentStatusFilter:'all',
  search:params.get('paymentSearch')||'',
  from:dateValue(params.get('paymentFrom')),
  to:dateValue(params.get('paymentTo')),
 };
}

export const paymentRowKey=(row:RoomTransferRecord)=>row.game.id+':'+row.transfer.id;

export function paymentGameDay(stamp:number){
 const parts=gameDayFormatter.formatToParts(new Date(stamp*1000));
 return ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value||'').join('-');
}

/** The exact open records behind a total, with the same immutable-ID scope. */
export function paymentSummaryRecords(
 records:RoomTransferRecord[],scope:PaymentScope,memberId:string,group:Exclude<PaymentGroup,'all'>,
){
 return records.filter(({transfer})=>{
  if(!isOpenPayment(transfer.status))return false;
  if(scope==='mine')return !!memberId&&(group==='pay'?transfer.from===memberId:transfer.to===memberId);
  return group==='pay'?isDuePayment(transfer.status):paymentBucket(transfer.status)==='confirmation';
 });
}

/** Presentation-only filters. The shared loader remains the financial source. */
export function filterPaymentOverview(
 records:RoomTransferRecord[],scope:PaymentScope,memberId:string,query:PaymentOverviewQuery,
){
 const needle=query.search.trim().toLocaleLowerCase('en-AU');
 if(query.from&&query.to&&query.from>query.to)return [];
 const matchingGroup=query.group==='all'?records:paymentSummaryRecords(records,scope,memberId,query.group);
 return matchingGroup.filter(row=>{
  const {transfer}=row;
  const personal=transfer.from===memberId||transfer.to===memberId;
  if(scope==='mine'&&!personal)return false;
  if(query.status!=='all'&&transfer.status!==query.status)return false;
  const names=scope==='club'?transfer.from_name+' '+transfer.to_name:
   transfer.from===memberId?transfer.to_name:transfer.from_name;
  if(needle&&!names.toLocaleLowerCase('en-AU').includes(needle))return false;
  if(query.from||query.to){
   const day=paymentGameDay(row.game.scheduled_at);
   if(query.from&&day<query.from||query.to&&day>query.to)return false;
  }
  return true;
 }).sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at||paymentRowKey(a).localeCompare(paymentRowKey(b)));
}

/** Mirrors the existing UI gates; the API still authorises every write. */
export function canTakePaymentAction(row:RoomTransferRecord,action:PaymentAction,context:{
 memberId:string|null;canManage:boolean;control?:PaymentControlState;
}){
 if(!context.memberId||!row.transfer.id||row.game.status!=='settled'||row.transfer.status==='legacy')return false;
 if(action==='record_paid')return context.canManage&&row.transfer.status!=='paid';
 if(context.control!=='enabled')return false;
 if(action==='sent')return context.memberId===row.transfer.from&&
  (row.transfer.status==='owed'||row.transfer.status==='not_received');
 return context.memberId===row.transfer.to&&row.transfer.status==='payer_claimed';
}


/** One canonical workspace view. Old links remain readable without mounting Insights. */
export type PaymentSection='outstanding'|'confirmations'|'history'|'reconciliation';
export type PaymentWorkspaceView={scope:PaymentScope;section:PaymentSection;status:PaymentStatusFilter;direction:PaymentGroup;playerId:string;allOpen:boolean};
export function paymentWorkspaceView(params:{get:(name:string)=>string|null},canManage:boolean,legacyAnchor=false):PaymentWorkspaceView{
 const legacyView=params.get('paymentsView');
 const legacy=legacyView==='ledger'||legacyView==='classic'||legacyView==='tools'||legacyAnchor&&legacyView!=='overview';
 const requested=params.get('paymentSection');
 const rawStatus=params.get('paymentStatus');
 const oldFilter=params.get('payments');
 let scope:PaymentScope=canManage&&(params.get('paymentsScope')==='club'||!params.get('paymentsScope')&&(legacy||requested==='reconciliation'))?'club':'mine';
 let section:PaymentSection=requested==='outstanding'||requested==='confirmations'||requested==='history'||requested==='reconciliation'?requested:
  legacy?(scope==='club'?'reconciliation':'history'):
  rawStatus==='payer_claimed'?'confirmations':rawStatus==='not_received'?'outstanding':
  rawStatus==='legacy'||rawStatus==='paid'||oldFilter==='all'||oldFilter==='paid'?'history':'outstanding';
 if(section==='reconciliation'&&scope!=='club')section='history';
 const validStatus=readPaymentOverviewQuery(params).status;
 const status:PaymentStatusFilter=section==='confirmations'?'payer_claimed':
  section==='outstanding'?(validStatus==='owed'||validStatus==='not_received'?validStatus:'all'):
  section==='history'?(rawStatus!==null?validStatus:oldFilter==='all'||legacy&&oldFilter!=='paid'||requested==='reconciliation'?'all':'paid'):section==='reconciliation'&&oldFilter==='paid'?'paid':validStatus;
 const direction=scope==='mine'&&(section==='outstanding'||section==='confirmations')?readPaymentOverviewQuery(params).group:'all';
 const allOpen=section==='outstanding'&&(params.get('paymentOpen')==='all'||!requested&&oldFilter==='outstanding'&&validStatus==='all');
 return {scope,section,status,direction,allOpen,playerId:scope==='club'&&section==='reconciliation'?params.get('paymentPlayer')||'':''};
}
export function workspacePaymentRows(records:RoomTransferRecord[],memberId:string,view:PaymentWorkspaceView,query:PaymentOverviewQuery){
 return filterPaymentOverview(records,view.scope,memberId,{...query,group:'all',status:'all'}).filter(({transfer:t})=>{
  if(view.section==='outstanding'&&!isDuePayment(t.status)&&!(view.allOpen&&paymentBucket(t.status)==='confirmation'))return false;
  if(view.section==='confirmations'&&paymentBucket(t.status)!=='confirmation')return false;
  if(view.status!=='all'&&t.status!==view.status)return false;
  if(view.direction==='pay'&&t.from!==memberId||view.direction==='receive'&&t.to!==memberId)return false;
  return !view.playerId||t.from===view.playerId||t.to===view.playerId;
 });
}
/** Balances are a read-only projection of saved open transfers, not a new payment plan. */
export function paymentParticipantBalances(records:RoomTransferRecord[]){
 const people=new Map<string,{id:string;name:string;payable:number;receivable:number;awaiting:number;count:number}>();
 const get=(id:string,name:string)=>{const person=people.get(id)||{id,name,payable:0,receivable:0,awaiting:0,count:0};people.set(id,person);return person;};
 for(const {transfer:t} of records){
  if(!isOpenPayment(t.status))continue;
  const payer=get(t.from,t.from_name),recipient=get(t.to,t.to_name);
  if(isDuePayment(t.status)){payer.payable+=t.amount;recipient.receivable+=t.amount;}else{payer.awaiting+=t.amount;recipient.awaiting+=t.amount;}
  payer.count++;recipient.count++;
 }
 return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
export function samePaymentRecord(a:RoomTransferRecord,b:RoomTransferRecord){
 return a.game.id===b.game.id&&a.game.event_id===b.game.event_id&&a.game.results_token===b.game.results_token&&b.game.status==='settled'&&
  a.transfer.id===b.transfer.id&&a.transfer.from===b.transfer.from&&a.transfer.to===b.transfer.to&&
  a.transfer.amount===b.transfer.amount&&a.transfer.status===b.transfer.status;
}
