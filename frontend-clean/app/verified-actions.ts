// Application-domain controllers only. The original APIs and financial rules
// remain authoritative; this module has no presentation or legacy CSS imports.
import {api,type Game,type RoomDashboardLayout} from '@domain/api';
import {validCorrectionReason} from '@domain/payment-history-contract';
import {paymentReview} from '@domain/payment-review';
import {canTakePaymentAction,samePaymentRecord,type PaymentAction} from '@domain/payment-overview';
import {loadRoomTransfers,type RoomTransferRecord,type RoomTransferLoad} from '@domain/room-payment-schedule';
export type SavedAction=PaymentAction|'record_owed'|'record_not_received';
export const actionLabel:Record<SavedAction,string>={sent:'Mark as sent',received:'Confirm received',not_received:'Report not received',record_paid:'Record paid',record_owed:'Record unpaid',record_not_received:'Record not received'};
export const isManagerAction=(action:SavedAction)=>action.startsWith('record_');
export const targetStatus=(action:SavedAction)=>action==='sent'?'payer_claimed' as const:action==='received'||action==='record_paid'?'paid' as const:action==='record_owed'?'owed' as const:'not_received' as const;
export const eligible=(row:RoomTransferRecord)=>!!row.transfer.id&&row.game.status==='settled'&&!row.game.historical_import&&row.game.payment_history!=='unverified'&&row.transfer.status!=='legacy'&&Number.isSafeInteger(row.transfer.amount)&&row.transfer.amount>0;
export function assertLedger(load:RoomTransferLoad,roomId:string){
 const seen=new Set<string>();
 for(const row of load.records){
  const {game:g,transfer:t}=row,k=g.id+':'+t.id;
  if(g.event_id!==roomId||g.status!=='settled'||g.historical_import||g.payment_history==='unverified'||!g.id||!Number.isSafeInteger(g.scheduled_at)||!t.id||!t.from||!t.to||!Number.isSafeInteger(t.amount)||t.amount<0||!['owed','paid','not_received','payer_claimed','legacy'].includes(String(t.status))||seen.has(k))throw Error('Unverified or duplicate payment record');
  seen.add(k);
 }
 return load;
}
export async function verifyAccess(roomId:string,memberId:string,required:'member'|'manager'|'host'='member'){
 const [me,rooms]=await Promise.all([api.auth.me(),api.events.list()]);
 const room=rooms.find(r=>r.id===roomId);
 if(me.id!==memberId||!room||required==='manager'&&room.role!=='host'&&room.role!=='cohost'||required==='host'&&room.role!=='host')throw Error('Your current account or club permissions could not be verified. Reopen this workspace.');
 return room;
}
export class UnverifiedWrite extends Error { constructor(message:string){super(message);this.name='UnverifiedWrite'} }
export async function savePayment({roomId,memberId,scope,row,action,games,stillActive,reason}:{roomId:string;memberId:string;scope:'mine'|'club';row:RoomTransferRecord;action:SavedAction;games:Game[];stillActive:()=>boolean;reason?:string}){
 const manager=isManagerAction(action),target=targetStatus(action);
 if(manager&&!validCorrectionReason(reason))throw Error('Enter a correction reason (1–500 characters) after reviewing the saved and proposed status.');
 if(!eligible(row)||manager&&scope!=='club'||row.game.event_id!==roomId)throw Error('This payment is not eligible for that action.');
 await verifyAccess(roomId,memberId,manager?'manager':'member');
 const fresh=assertLedger(await loadRoomTransfers(roomId,games),roomId);
 const matches=fresh.records.filter(r=>r.game.id===row.game.id&&r.transfer.id===row.transfer.id);
 if(matches.length!==1||!samePaymentRecord(row,matches[0])||!eligible(matches[0]))throw Error('A saved payment changed. Refresh and review before trying again.');
 const record=matches[0];
 if(record.transfer.status===target)throw Error('This status is already recorded.');
 if(!manager){
  const control=await api.games.settlementControl(record.game.id);
  if(control.game_id!==record.game.id||!canTakePaymentAction(record,action as PaymentAction,{memberId,canManage:false,control:control.enabled===true?'enabled':'not_started'}))throw Error('Payment confirmation is unavailable for this account or game.');
 }
 if(!stillActive())throw Error('The original workspace has been closed.');
 // Verify the current identity again immediately before an intentional write.
 await verifyAccess(roomId,memberId,manager?'manager':'member');
 if(!stillActive())throw Error('The original workspace has been closed.');
 try{
  if(manager){
   if(target==='payer_claimed')throw Error('Invalid host correction');
   const result=await api.games.setTransferStatus(record.game.id,record.transfer.id!,target,reason?.trim(),paymentReview(row.game,row.transfer));
   if(!result.ok)throw Error('Status update was not acknowledged.');
  }else{
   const result=await api.games.respondToTransfer(record.game.id,record.transfer.id!,action as 'sent'|'received'|'not_received',paymentReview(row.game,row.transfer));
   if(!result.ok||result.status!==target)throw Error('Confirmation response was not verified.');
  }
  const saved=assertLedger(await loadRoomTransfers(roomId,games),roomId);
  const changed=saved.records.filter(r=>samePaymentRecord({...record,transfer:{...record.transfer,status:target}},r)&&(target==='paid'?typeof r.transfer.paid_at==='number'&&r.transfer.paid_at>0:r.transfer.paid_at==null));
  if(changed.length!==1)throw Error('Saved status could not be verified.');
  return {saved,message:target==='payer_claimed'?'Marked as sent. The recipient still needs to confirm.':target==='paid'?'Verified in the saved ledger as paid.':target==='not_received'?'Verified as not received.':'Verified as outstanding.'};
 }catch{throw new UnverifiedWrite('The payment update could not be verified. Review the latest saved records before retrying; the change may have been applied.')}
}
export async function saveClubLayout(roomId:string,memberId:string,current:RoomDashboardLayout,next:RoomDashboardLayout,active:()=>boolean){
 await verifyAccess(roomId,memberId,'host');
 const before=await api.events.dashboardLayout(roomId);
 if(before.event_id!==roomId||before.layout!==current)throw Error('The saved layout changed. Reload and review before saving.');
 if(!active())throw Error('The original workspace has been closed.');
 const saved=await api.events.saveDashboardLayout(roomId,next);
 if(saved.event_id!==roomId||saved.layout!==next)throw Error('The saved layout was not acknowledged.');
 const after=await api.events.dashboardLayout(roomId);
 if(after.event_id!==roomId||after.layout!==next)throw Error('The saved layout could not be verified.');
 return after.layout;
}
