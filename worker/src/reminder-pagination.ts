// Keyset pages bound each database read. Only a successfully processed page
// advances the cursor; repeated reads and runs use stable dispatch keys.
export const REMINDER_PAGE_SIZE=100;
export async function visitReminderPages<T extends {id:string}>(read:(after:string)=>Promise<readonly T[]>,visit:(row:T)=>Promise<void>,size=REMINDER_PAGE_SIZE){
 if(!Number.isSafeInteger(size)||size<=0||size>100)throw Error('Invalid reminder page size');
 let cursor='';let total=0;
 for(;;){
  let page:readonly T[]|undefined;
  for(let attempt=0;attempt<3;attempt++){try{page=await read(cursor);break}catch(e){if(attempt===2)throw e}}
  if(!page||page.length>size||page.some((v,i)=>!v||typeof v.id!=='string'||!v.id||v.id<=(i?page![i-1].id:cursor)))throw Error('Reminder page order could not be verified');
  for(const row of page){await visit(row);total++}
  if(page.length<size)return total;
  cursor=page[page.length-1].id;
 }
}
export function gameReminderKey(id:string,slot:'day'|'soon'|'deadline',version:number){return 'game-reminder:'+id+':'+slot+':'+version}
// Payment reminder occurrence is a rolling 24-hour interval anchored to the
// saved last confirmed reminder (or initial eligible time), not the cron time.
export const PAYMENT_REMINDER_GRACE=6*3600;
export const PAYMENT_REMINDER_GAP=24*3600;
export function paymentReminderAnchor(created:number,broadcast:number,last:number|null){return Math.max(broadcast+PAYMENT_REMINDER_GAP,created+PAYMENT_REMINDER_GRACE,last===null?0:last+PAYMENT_REMINDER_GAP)}
export function paymentReminderKey(id:string,anchor:number,now:number){return 'payment-reminder:'+id+':'+Math.max(0,Math.floor((now-anchor)/PAYMENT_REMINDER_GAP))+':'+anchor}
