import type {RsvpBoard,NativeRsvpReceipt} from './api';
type Choice={value:string;label:string;status:'yes'|'maybe'|'no'};
export type RsvpSelection={choice:string;status:Choice['status'];seat:number|null};
const defaults:Choice[]=[{value:'late',label:'Running late',status:'yes'},{value:'maybe',label:'Maybe',status:'maybe'},{value:'not-coming',label:'Not coming',status:'no'}];
export function nativeRsvpChoices(board:Pick<RsvpBoard,'options'|'responses'>):Choice[]{
 if(!Array.isArray(board.options)||board.options.some(v=>typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))return [];
 const replies=board.responses?.length?board.responses:defaults;
 if(!Array.isArray(replies)||replies.some(v=>!v||typeof v.value!=='string'||!v.value||typeof v.label!=='string'||!['yes','maybe','no'].includes(v.status)))return [];
 const options:Choice[]=board.options.map(value=>{const [h,m]=value.split(':').map(Number);return {value,label:(h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+' '+(h<12?'am':'pm'),status:'yes'}});
 const result=[...options,...replies];
 return new Set(result.map(v=>v.value)).size===result.length?result:[];
}
export function scopedRsvpBoard(board:RsvpBoard,roomId:string,gameId:string){
 if(!board?.game||board.game.id!==gameId||board.event?.id!==roomId||!Array.isArray(board.guests)||!Array.isArray(board.players)||board.guests.some(g=>!g||!g.id)||new Set(board.guests.map(g=>g.id)).size!==board.guests.length)throw Error('The saved RSVP board could not be verified for this game.');
 return board;
}
export function reviewNativeRsvp(board:RsvpBoard,selection:RsvpSelection,now:number){
 if(!['scheduled','lobby'].includes(board.game.status)||board.planning?.deadline_closed||typeof board.planning?.deadline_at==='number'&&board.planning.deadline_at<=now)throw Error('RSVPs are closed. Contact the host.');
 const choice=nativeRsvpChoices(board).find(c=>c.value===selection.choice);
 if(!choice||choice.status!==selection.status)throw Error('The saved RSVP choices changed. Review them before saving.');
 const seat=choice.status==='yes'?selection.seat:null;
 if(seat!==null&&(!Number.isSafeInteger(seat)||seat<1||seat>board.game.seats))throw Error('Choose a valid seat.');
 return {...selection,seat};
}
// A displayed name is never used as evidence of a saved response. Only the
// authenticated account's linked RSVP or the original server-issued edit proof.
export function verifiedNativeRsvp(board:RsvpBoard,expected:RsvpSelection,receipt?:NativeRsvpReceipt|null,previousAccountRsvp?:string|null){
 if(receipt&&(receipt.ok!==true||!receipt.id||receipt.arrival_option!==expected.choice||receipt.status!==expected.status))return null;
 const accountBound=board.account_bound===true;
 if(accountBound&&receipt&&receipt.account_bound!==true)return null;
 if(!accountBound&&(!receipt||receipt.account_bound||typeof receipt.edit_token!=='string'||!/^([a-f0-9]{64})$/.test(receipt.edit_token)))return null;
 const id=accountBound?board.my_rsvp_id:receipt?.id;
 if(!id||receipt&&receipt.id!==id||previousAccountRsvp&&previousAccountRsvp!==id)return null;
 const matches=board.guests.filter(g=>g.id===id);
 if(matches.length!==1)return null;
 const item=matches[0];
 if(item.arrival_option!==expected.choice||item.status!==expected.status)return null;
 const wanted=expected.status==='yes'?expected.seat:null;
 if(item.seat_number!==wanted){
  // The current Worker deliberately stores no separate reservation for an
  // already assigned physical seat; its exact account-bound receipt confirms it.
  if(!(accountBound&&wanted!==null&&item.seat_number===null&&receipt?.seat_number===wanted&&board.players.some(p=>p.seat_number===wanted)))return null;
 }
 return item;
}
