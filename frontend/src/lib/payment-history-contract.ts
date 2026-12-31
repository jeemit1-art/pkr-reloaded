export type PaymentHistoryEvent={id:string;action:string;previous_status:string|null;new_status:string|null;created_at:number;actor_id:string|null;actor_name:string|null;actor_role:string|null;actor_capacity:string|null;reason:string|null};
export type PaymentHistoryPage={event_id:string;game_id:string;transfer_id:string;viewer_id:string;current_status:string;history_revision?:string;metadata_enabled:boolean;history_may_be_incomplete:boolean;missing_details:boolean;events:PaymentHistoryEvent[];next_cursor:string|null};
export type PaymentHistoryScope={roomId:string;gameId:string;transferId:string;memberId:string};
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0;
const nullable=(v:unknown)=>v===null||typeof v==='string';
export const validCorrectionReason=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>=1&&v.trim().length<=500;
export function verifyPaymentHistory(data:unknown,scope:PaymentHistoryScope):PaymentHistoryPage{
 const p=data as PaymentHistoryPage;
 if(!p||p.event_id!==scope.roomId||p.game_id!==scope.gameId||p.transfer_id!==scope.transferId||p.viewer_id!==scope.memberId||!text(p.current_status)||p.history_revision!==undefined&&(typeof p.history_revision!=='string'||!/^[a-f0-9]{64}$/.test(p.history_revision))||typeof p.metadata_enabled!=='boolean'||typeof p.history_may_be_incomplete!=='boolean'||typeof p.missing_details!=='boolean'||!Array.isArray(p.events)||p.events.length>100||p.next_cursor!==null&&(!text(p.next_cursor)||!/^\d{1,16}:\d{1,16}$/.test(p.next_cursor)))throw Error('The saved payment history could not be verified.');
 const ids=new Set<string>();let prior=0;
 for(const e of p.events){
  if(!e||!text(e.id)||ids.has(e.id)||!text(e.action)||!Number.isSafeInteger(e.created_at)||e.created_at<prior||!nullable(e.previous_status)||!nullable(e.new_status)||!nullable(e.actor_id)||!nullable(e.actor_name)||!nullable(e.reason)||!(e.actor_role===null||['member','cohost','host'].includes(e.actor_role))||!(e.actor_capacity===null||['payer','recipient','administrator'].includes(e.actor_capacity)))throw Error('The saved payment history contains an unverified event.');
  ids.add(e.id);prior=e.created_at;
 }
 return p;
}
// Older servers can supply a single page, but do not prove that subsequent
// pages belong to the same saved revision. Never combine unversioned pages.
export function mergePaymentHistoryPages(previous:PaymentHistoryPage,page:PaymentHistoryPage):PaymentHistoryPage{
 const ids=new Set(previous.events.map(e=>e.id));
 const boundary=previous.events.at(-1)?.created_at??0;
 if(!previous.next_cursor||!previous.history_revision||previous.history_revision!==page.history_revision||previous.event_id!==page.event_id||previous.game_id!==page.game_id||previous.transfer_id!==page.transfer_id||previous.viewer_id!==page.viewer_id||previous.current_status!==page.current_status||previous.metadata_enabled!==page.metadata_enabled||!page.events.length||page.events[0].created_at<boundary||page.events.some(e=>ids.has(e.id))||page.next_cursor===previous.next_cursor)throw Error('Payment history changed or cannot be verified. Refresh the history.');
 return {...page,missing_details:previous.missing_details||page.missing_details,history_may_be_incomplete:previous.history_may_be_incomplete||page.history_may_be_incomplete,events:[...previous.events,...page.events]};
}
export function historyActor(e:PaymentHistoryEvent){
 const name=e.actor_id&&e.actor_name?e.actor_name:'Unidentified historical actor';
 const role=e.actor_role==='host'?'Host':e.actor_role==='cohost'?'Co-host':e.actor_role==='member'?'Member':'Role not recorded';
 const capacity=e.actor_capacity==='administrator'?'Administrative correction':e.actor_capacity==='payer'?'Payer claim':e.actor_capacity==='recipient'?'Recipient response':'Action capacity not recorded';
 return `${name} · ${role} · ${capacity}`;
}
export function historyAction(action:string){
 const labels:Record<string,string>={sent:'Marked as sent',received:'Confirmed received',not_received:'Reported not received',host_override:'Administrative correction',host_bulk_paid:'Administrative paid correction',host_bulk_owed:'Administrative unpaid correction'};
 return Object.prototype.hasOwnProperty.call(labels,action)?labels[action]:'Recorded historical action ('+action+')';
}
