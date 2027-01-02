// Observation only; no new persistence, retry, job invocation or scheduling.
export type JobName='tournament_clock'|'historical_cleanup'|'native_receipts'|'payment_reminders'|'game_reminders';
export const jobIntervals:Record<JobName,number>={tournament_clock:60000,historical_cleanup:60000,native_receipts:3600000,payment_reminders:3600000,game_reminders:3600000};
export type JobCounts={scanned:number|null;eligible:number|null;attempted:number|null;accepted:number|null;suppressed:number|null;failed:number|null;unconfirmed:number|null;backlog:number|null};
export const unknownJobCounts=():JobCounts=>({scanned:null,eligible:null,attempted:null,accepted:null,suppressed:null,failed:null,unconfirmed:null,backlog:null});
export type ReminderCounts={scanned:number;eligible:number;attempted:number;accepted:number;suppressed:number;failed:number;unconfirmed:number;backlog:number|null};
export const reminderCounts=():ReminderCounts=>({scanned:0,eligible:0,attempted:0,accepted:0,suppressed:0,failed:0,unconfirmed:0,backlog:null});
const whole=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
export async function monitorJob(name:JobName,scheduled:number,release:string|undefined,work:()=>Promise<unknown>,counts:()=>JobCounts=unknownJobCounts,emit:(s:string)=>void=console.info,clock=Date.now){
 const reference=crypto.randomUUID(),started=clock(),build=/^[a-f0-9]{40}$/.test(release??'')?release:'unverified';
 const publish=(phase:'started'|'finished'|'failed')=>{
  try{const raw=phase==='started'?unknownJobCounts():counts(),safe=unknownJobCounts();
   for(const k of Object.keys(safe) as (keyof JobCounts)[]){const value=raw[k];safe[k]=whole(value)?value:null}
   emit(JSON.stringify({kind:'PKR_JOB_V1',job:name,reference,environment:'production',release:build,scheduled_ms:whole(scheduled)?scheduled:null,observed_ms:clock(),phase,elapsed_ms:Math.max(0,clock()-started),counts:safe}));
  }catch{}
 };
 publish('started');try{const result=await work();publish('finished');return result}catch(e){publish('failed');throw e}
}
export type JobObservation={phase:'started'|'finished'|'failed';scheduled_ms:number;observed_ms:number;counts:JobCounts};
export function jobState(name:JobName,row:JobObservation|null,now:number){
 if(!row||!whole(row.scheduled_ms)||!whole(row.observed_ms)||row.observed_ms<row.scheduled_ms||row.observed_ms>now)return 'unverified';
 if(now-row.scheduled_ms>2*jobIntervals[name])return 'missed_or_stale';
 if(row.phase==='failed'||(row.counts.failed??0)>0)return 'failed';
 if(row.phase!=='finished')return 'incomplete';
 if((row.counts.unconfirmed??0)>0||(row.counts.backlog??0)>0)return 'attention';
 if(row.counts.eligible===0)return 'ran_no_eligible';
 return 'ran_counts_partial';
}
export async function observedReminderSend(send:()=>Promise<number>,metrics?:ReminderCounts){
 if(metrics)metrics.attempted++;
 try{const accepted=await send();if(metrics){if(Number.isSafeInteger(accepted)&&accepted>0)metrics.accepted+=accepted;else metrics.unconfirmed++;}return accepted}
 catch(e){if(metrics)metrics.failed++;throw e}
}
