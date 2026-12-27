// Pre-game policy stored alongside the existing RSVP settings; old time arrays
// remain valid. The cutoff is relative to the saved start, including reschedules.
export type GamePlanningPolicy={rsvp_deadline_hours:number;reminder_day:boolean;reminder_soon:boolean;reminder_deadline:boolean};
export const defaultGamePolicy:GamePlanningPolicy={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false};
export function policyInput(raw:unknown):GamePlanningPolicy|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const o=raw as Record<string,unknown>,hours=o.rsvp_deadline_hours===undefined?0:o.rsvp_deadline_hours;
 if(typeof hours!=='number'||!Number.isInteger(hours)||hours<0||hours>168)return null;
 for(const k of ['reminder_day','reminder_soon','reminder_deadline'])if(o[k]!==undefined&&typeof o[k]!=='boolean')return null;
 if(hours===0&&o.reminder_deadline===true)return null;
 return {rsvp_deadline_hours:hours,reminder_day:o.reminder_day!==false,reminder_soon:o.reminder_soon!==false,reminder_deadline:hours>0&&o.reminder_deadline===true};
}
export function savedGamePolicy(raw:unknown):GamePlanningPolicy{
 try{return policyInput(JSON.parse(String(raw)))||{...defaultGamePolicy}}catch{return {...defaultGamePolicy}}
}
export function deadlineAt(policy:GamePlanningPolicy,scheduled:number):number|null{
 return policy.rsvp_deadline_hours>0?scheduled-policy.rsvp_deadline_hours*3600:null;
}
export function publicGamePolicy(raw:unknown,scheduled:number,now=Math.floor(Date.now()/1000)){
 const policy=savedGamePolicy(raw),at=deadlineAt(policy,scheduled);
 return {...policy,deadline_at:at,deadline_closed:at!==null&&at<=now};
}
export function seriesCount(repeat:unknown,value:unknown):number|null{
 if(repeat===undefined||repeat===null||repeat==='none')return value===undefined||value===1?1:null;
 if(repeat!=='weekly'&&repeat!=='fortnightly')return null;
 return value===undefined?4:typeof value==='number'&&Number.isInteger(value)&&value>=2&&value<=4?value:null;
}
// Aliases are supplied only by static SQL in server code, never request data.
// Re-check the cutoff inside the same write, not merely before awaiting a read.
export function rsvpDeadlineGuard(alias:'g'|'games'='g'){
 return "NOT EXISTS(SELECT 1 FROM game_rsvp_arrivals dp WHERE dp.game_id="+alias+".id AND CASE WHEN json_valid(dp.options_json) THEN CASE WHEN json_type(dp.options_json,'$.rsvp_deadline_hours')='integer' AND json_extract(dp.options_json,'$.rsvp_deadline_hours') BETWEEN 1 AND 168 THEN "+alias+".scheduled_at-json_extract(dp.options_json,'$.rsvp_deadline_hours')*3600<=unixepoch() ELSE 0 END ELSE 0 END)";
}
// Preserve policy and series metadata across old arrival-choice edits.
export const mergeArrivalSettings="json_patch(CASE WHEN json_valid(game_rsvp_arrivals.options_json) THEN CASE WHEN json_type(game_rsvp_arrivals.options_json)='object' THEN game_rsvp_arrivals.options_json WHEN json_type(game_rsvp_arrivals.options_json)='array' THEN json_object('times',json(game_rsvp_arrivals.options_json)) ELSE '{}' END ELSE '{}' END,excluded.options_json)";
