import {homePaymentAmounts,type HomePaymentAmounts} from './payment-state';
import type {RoomTransferLoad} from './room-payment-schedule';
export function verifiedHomePaymentAmounts(load:RoomTransferLoad|null,roomId:string,memberId:string):HomePaymentAmounts|null{
 if(!load||!roomId||!memberId||load.unavailable.length)return null;
 const seen=new Set<string>();
 for(const {game,transfer:t} of load.records){
  const key=JSON.stringify([game.id,t.id]);
  if(!game.id||!t.id||game.event_id!==roomId||game.status!=='settled'||game.historical_import||game.payment_history==='unverified'||seen.has(key))return null;
  seen.add(key);
 }
 return homePaymentAmounts(load.records.map(r=>r.transfer),memberId);
}
