import {getMe,getRooms,getRoomLedger,getApprovalQueue} from './api';
import {inviteApi} from './invitation-api';
import {personalLedger} from './records';
import {verifyHomeAttendance,homeInboxCounts,homePaymentActionCounts,type HomeIdentity} from './home-attention-contract';
import {useHomeAttention,type HomeAttentionIO} from './use-home-attention';
import {AppState} from 'react-native';
async function verify(s:HomeIdentity){const [me,rooms]=await Promise.all([getMe(),getRooms()]);if(me.id!==s.memberId||!rooms.some(r=>r.id===s.roomId&&r.role===s.role&&r.status!=='ended'))throw Error('Selected account or club access changed.')}
async function read(s:HomeIdentity){await verify(s);return verifyHomeAttendance(await inviteApi.homeAttendance(s.roomId),s)}
function subscribe(refresh:()=>void){const app=AppState.addEventListener('change',state=>{if(state==='active')refresh()});const t=setInterval(()=>{if(AppState.currentState==='active')refresh()},30000);return()=>{app.remove();clearInterval(t)}}
export function useNativeHomeAttention(scope:HomeIdentity,revision:number,changed?:()=>void){
 const io:HomeAttentionIO={
  read,
  load:async s=>{await verify(s);const [attendance,payments,approvals,inbox]=await Promise.all([
   inviteApi.homeAttendance(s.roomId).then(raw=>verifyHomeAttendance(raw,s)).catch(()=>null),
   getRoomLedger(s.roomId).then(l=>{const p=personalLedger(l,s.roomId,s.memberId);return homePaymentActionCounts(p.items.map(r=>r.transfer),s.memberId,p.historicalGames>0||p.unverified>0)}).catch(()=>null),
   s.role==='host'?getApprovalQueue(s.roomId,s.memberId).then(q=>q.count).catch(()=>null):Promise.resolve(null),
   inviteApi.inbox().then(r=>homeInboxCounts(r,s.memberId)).catch(()=>null),
  ]);await verify(s);return {attendance,payments,approvals,inbox}},
  respond:(id,choice,seat)=>inviteApi.respond(id,choice,seat),join:id=>inviteApi.waitlist(id,'join'),subscribe,changed,
 };
 return useHomeAttention(scope,revision,io);
}
