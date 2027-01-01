import {api} from '@domain/api';
import {inviteApi} from '@domain/invitation-api';
import {loadRoomTransfers,type RoomTransferLoad} from '@domain/room-payment-schedule';
import {verifiedHomePaymentAmounts} from '@domain/home-payment-amounts';
import {subscribeClubRefresh} from '@domain/club-refresh';
import {verifyHomeAttendance,homeInboxCounts,homePaymentActionCounts,type HomeIdentity} from '@domain/home-attention-contract';
import {useHomeAttention,type HomeAttentionIO} from './use-home-attention';
import type {Game} from '@domain/api';
async function verify(s:HomeIdentity){
 const [me,rooms]=await Promise.all([api.auth.me(),api.events.list()]);
 if(me.id!==s.memberId||!rooms.some(r=>r.id===s.roomId&&r.role===s.role&&r.status!=='ended'))throw Error('Selected account or club access changed.');
}
async function read(s:HomeIdentity){await verify(s);return verifyHomeAttendance(await inviteApi.homeAttendance(s.roomId),s)}
function checkedPayments(load:RoomTransferLoad,s:HomeIdentity){return verifiedHomePaymentAmounts(load,s.roomId,s.memberId)?homePaymentActionCounts(load.records.map(r=>r.transfer),s.memberId):null}
export function useWebHomeAttention(scope:HomeIdentity,revision:number,games?:Game[],changed?:()=>void){
 const io:HomeAttentionIO={
  read,
  load:async s=>{
   await verify(s);
   const [attendance,payments,approval,inbox]=await Promise.all([
    inviteApi.homeAttendance(s.roomId).then(raw=>verifyHomeAttendance(raw,s)).catch(()=>null),
    loadRoomTransfers(s.roomId,games).then(l=>checkedPayments(l,s)).catch(()=>null),
    s.role==='host'?api.events.approvalQueue(s.roomId,s.memberId).then(q=>q.count).catch(()=>null):Promise.resolve(null),
    inviteApi.inbox().then(r=>homeInboxCounts(r,s.memberId)).catch(()=>null),
   ]);
   await verify(s);return {attendance,payments,approvals:approval,inbox};
  },
  respond:(id,choice,seat)=>inviteApi.respond(id,choice,seat),join:id=>inviteApi.waitlist(id,'join'),
  subscribe:refresh=>subscribeClubRefresh(refresh),changed,
 };
 return useHomeAttention(scope,revision,io);
}
