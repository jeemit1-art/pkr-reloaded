// Shared layout is a club-scoped server preference. Preview is local only.
export type SharedLayout='command'|'live';
export type SharedLayoutRecord={event_id:string;layout:SharedLayout;updated_at?:number|null};
export const sharedLayoutName=(layout:SharedLayout)=>layout==='command'?'Command Centre':'Live Poker';
export function sharedLayoutPreview(layout:SharedLayout){
 const game='Current or next game and attendance actions';
 const summaries='Club overview and personal payment summaries';
 const records='Upcoming games and latest results';
 return layout==='command'?[game,summaries,records]:[game,records,summaries];
}
export function verifiedSharedLayout(record:SharedLayoutRecord,roomId:string){
 if(!roomId||!record||record.event_id!==roomId||!['command','live'].includes(record.layout))throw Error('The saved layout could not be verified for this club.');
 return record.layout;
}
/** Recheck before writing and read back even if the acknowledgement was lost.
 * The existing server remains authoritative for permission and persistence. */
export async function saveVerifiedSharedLayout(read:()=>Promise<SharedLayoutRecord>,write:(layout:SharedLayout)=>Promise<unknown>,roomId:string,base:SharedLayout,next:SharedLayout,active:()=>boolean){
 const check=()=>{if(!active())throw Error('Account, club or host access changed. Reopen club settings.')};
 if(!['command','live'].includes(base)||!['command','live'].includes(next))throw Error('Choose a valid dashboard layout.');
 check();const before=verifiedSharedLayout(await read(),roomId);check();
 if(before===next)return before;
 if(before!==base)throw Error('The saved layout has changed. Reload and review the current club layout before saving.');
 try{await write(next)}catch{/* A lost response is not proof the change failed. */}
 check();let after:SharedLayoutRecord;
 try{after=await read()}catch{throw Error('The saved layout could not be checked. Retry to check the current setting before another save.')}
 check();const result=verifiedSharedLayout(after,roomId);
 if(result!==next)throw Error('The requested layout is not confirmed in saved club settings. Review and retry.');
 return result;
}
