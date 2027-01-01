import type {Env} from './types';
import {reportingUnusedSeats} from './reporting-unused-seats';
import {checkedPlayerAttendance,type AttendanceSession,type PlayerAttendance} from './batch4-attendance-contract';
type Scope={viewer_role:string;joined_at:number};
type Row={id:string;scheduled_at:number;status:'settled'|'cancelled';has_player:number;net:number|null;settled_at:number|null;buy_ins:number|null;answer:string|null;answer_at:number|null;rsvp_configured:number};
const SCOPE_SQL="SELECT v.role AS viewer_role,p.joined_at FROM event_members v JOIN event_members p ON p.event_id=v.event_id AND p.user_id=? WHERE v.event_id=? AND v.user_id=? AND (v.user_id=p.user_id OR v.role IN ('host','cohost'))";
const BASE="SELECT g.id,g.scheduled_at,g.status,CASE WHEN p.user_id IS NULL THEN 0 ELSE 1 END AS has_player,p.net,p.settled_at,p.buy_ins,";
const RSVP="r.status AS answer,r.created_at AS answer_at,CASE WHEN a.game_id IS NULL THEN 0 ELSE 1 END AS rsvp_configured";
const LEGACY="NULL AS answer,NULL AS answer_at,0 AS rsvp_configured";
const FROM=" FROM games g LEFT JOIN game_players p ON p.game_id=g.id AND p.user_id=?";
const JOINS=" LEFT JOIN game_rsvp_member_links l ON l.game_id=g.id AND l.user_id=? LEFT JOIN game_rsvp_guests r ON r.id=l.rsvp_id AND r.game_id=g.id LEFT JOIN game_rsvp_arrivals a ON a.game_id=g.id";
const WHERE=" WHERE g.event_id=? AND g.status IN ('settled','cancelled') AND g.scheduled_at<=? ORDER BY g.scheduled_at DESC,g.id LIMIT 501";
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
export function projectPlayerAttendance(row:Row,joinedAt:number,unusedIds:string[],player:string):AttendanceSession{
 if(!positive(row.scheduled_at)||!['settled','cancelled'].includes(row.status)||![0,1].includes(row.has_player)||![0,1].includes(row.rsvp_configured)||row.answer!==null&&!['yes','no','maybe'].includes(row.answer))throw Error('Saved attendance data invalid.');
 const recorded=row.status==='settled'&&row.has_player===1&&typeof row.net==='number'&&Number.isSafeInteger(row.net)&&(positive(row.settled_at)||positive(row.buy_ins));
 const unused=row.status==='settled'&&row.has_player===1&&row.net===null&&row.buy_ins===0&&unusedIds.includes(player);
 // Membership after the most recent join, an account-bound response before
 // the scheduled time, or a linked saved result are positive evidence.
 // Earlier missing membership is unknown, not a missed invitation.
 const eligibility=joinedAt<=row.scheduled_at||row.answer!==null&&positive(row.answer_at)&&row.answer_at<=row.scheduled_at||recorded?'eligible':'unknown';
 const response=row.answer!==null?row.answer as AttendanceSession['response']:row.rsvp_configured===1&&eligibility==='eligible'?'unanswered':'unknown';
 return {game_id:row.id,date:row.scheduled_at,status:row.status,eligibility,response,outcome:row.status==='cancelled'?'not_applicable':recorded?'recorded':unused?'unused':'unknown'};
}
export async function readPlayerAttendance(env:Pick<Env,'DB'|'PKR_RSVP_V2'|'PKR_PHONE_MEMBERS_V1'|'PKR_INVITATIONS_V1'>,room:string,player:string,viewer:string,now=Math.floor(Date.now()/1000)):Promise<PlayerAttendance|null>{
 const linked=env.PKR_RSVP_V2==='1'&&(env.PKR_PHONE_MEMBERS_V1==='1'||env.PKR_INVITATIONS_V1==='1');
 const sql=BASE+(linked?RSVP:LEGACY)+FROM+(linked?JOINS:'')+WHERE,args=linked?[player,player,room,now]:[player,room,now];
 const batch=await env.DB.batch([env.DB.prepare(SCOPE_SQL).bind(player,room,viewer),env.DB.prepare(sql).bind(...args)]);
 if(batch.some(r=>!r.success))throw Error('Saved attendance unavailable.');
 const scope=batch[0].results[0] as Scope|undefined;
 if(!scope)return null;
 const rows=batch[1].results as Row[];
 const unused=rows.some(r=>r.has_player===1&&r.net===null&&r.buy_ins===0)?await reportingUnusedSeats(env.DB,room):new Map<string,string[]>();
 const after=await env.DB.prepare(SCOPE_SQL).bind(player,room,viewer).first<Scope>();
 if(!after||after.viewer_role!==scope.viewer_role||after.joined_at!==scope.joined_at)return null;
 return checkedPlayerAttendance({event_id:room,player_id:player,viewer_id:viewer,joined_at:scope.joined_at,complete:rows.length<=500,sessions:rows.slice(0,500).map(r=>projectPlayerAttendance(r,scope.joined_at,unused.get(r.id)||[],player))},room,player,viewer);
}
