import type {Env} from './types';
import {decodeSettings} from './routes/rsvp-board';
import {publicGamePolicy} from './game-planning-policy';
import {verifyHomeAttendance,type HomeRole,type HomeGame,type HomeResponse,type HomeWaitlist,type AttendanceBreakdown,type HomeAttendance} from './home-attention-contract';
type GameRow={id:string;event_id:string;scheduled_at:number;status:'scheduled'|'lobby';seats:number;filled:number|null;options_json:string|null};
type MemberRow={role:HomeRole};
type RosterRow={game_id:string;user_id:string};
type AnswerRow={game_id:string;user_id:string;id:string;status:'yes'|'no'|'maybe';choice:string;seat_number:number|null};
type WaitRow={game_id:string;user_id:string;status:'waiting'|'offered';expires_at:number|null};
type PlayerRow={game_id:string;user_id:string;seat_number:number|null};
type SeatRow={game_id:string;seat_number:number};
type UnlinkedRow={game_id:string;total:number};
// All queries are bounded to the same saved pre-game list. No polling endpoint
// advances the waitlist, creates an RSVP, alters a balance, or sends a push.
const upcoming="WITH upcoming AS (SELECT id,event_id,scheduled_at,status,seats FROM games WHERE event_id=? AND status IN ('scheduled','lobby') ORDER BY scheduled_at,id LIMIT 101) ";
function keyed<T extends {game_id:string}>(rows:T[]){const m=new Map<string,T[]>();for(const r of rows){const list=m.get(r.game_id)||[];list.push(r);m.set(r.game_id,list)}return m}
export async function readHomeAttendance(env:Env,roomId:string,viewerId:string,now=Math.floor(Date.now()/1000)):Promise<HomeAttendance|null>{
 const db=env.DB;
 const results=await db.batch([
  db.prepare("SELECT m.role FROM event_members m JOIN events e ON e.id=m.event_id WHERE m.event_id=? AND m.user_id=? AND e.status='active'").bind(roomId,viewerId),
  db.prepare(upcoming+"SELECT g.*,a.options_json,c.filled FROM upcoming g LEFT JOIN game_rsvp_arrivals a ON a.game_id=g.id LEFT JOIN pkr_invitation_capacity c ON c.game_id=g.id ORDER BY g.scheduled_at,g.id").bind(roomId),
  db.prepare(upcoming+"SELECT g.id AS game_id,m.user_id FROM upcoming g JOIN event_members m ON m.event_id=g.event_id UNION SELECT g.id AS game_id,a.user_id FROM upcoming g JOIN pkr_game_invite_access a ON a.game_id=g.id AND a.revoked_at IS NULL").bind(roomId),
  db.prepare(upcoming+"SELECT g.id AS game_id,l.user_id,r.id,r.status,COALESCE(r.choice_value,r.arrival_option,'') AS choice,r.seat_number FROM upcoming g JOIN game_rsvp_member_links l ON l.game_id=g.id JOIN game_rsvp_guests r ON r.id=l.rsvp_id AND r.game_id=g.id").bind(roomId),
  db.prepare(upcoming+"SELECT g.id AS game_id,w.user_id,w.status,w.expires_at FROM upcoming g JOIN game_waitlist w ON w.game_id=g.id WHERE w.status='waiting' OR (w.status='offered' AND w.expires_at>?)").bind(roomId,now),
  db.prepare(upcoming+"SELECT g.id AS game_id,p.user_id,p.seat_number FROM upcoming g JOIN game_players p ON p.game_id=g.id").bind(roomId),
  db.prepare(upcoming+"SELECT g.id AS game_id,p.seat_number FROM upcoming g JOIN game_players p ON p.game_id=g.id WHERE p.seat_number IS NOT NULL UNION SELECT g.id AS game_id,r.seat_number FROM upcoming g JOIN game_rsvp_guests r ON r.game_id=g.id WHERE r.status='yes' AND r.seat_number IS NOT NULL").bind(roomId),
  db.prepare(upcoming+"SELECT g.id AS game_id,(SELECT count(*) FROM game_rsvp_guests r WHERE r.game_id=g.id AND NOT EXISTS(SELECT 1 FROM game_rsvp_member_links l WHERE l.rsvp_id=r.id))+(SELECT count(*) FROM game_rsvps r WHERE r.game_id=g.id) AS total FROM upcoming g").bind(roomId),
 ]);
 if(results.some(r=>!r.success||!Array.isArray(r.results)))throw Error('Attendance snapshot unavailable');
 const [m,gr,rr,ar,wr,pr,sr,ur]=results.map(r=>r.results);
 if(m.length!==1)return null;
 const role=(m[0] as MemberRow).role;if(!['host','cohost','member'].includes(role))return null;
 const roster=keyed(rr as RosterRow[]),answers=keyed(ar as AnswerRow[]),waits=keyed(wr as WaitRow[]),players=keyed(pr as PlayerRow[]),seats=keyed(sr as SeatRow[]),unlinked=keyed(ur as UnlinkedRow[]);
 const games:HomeGame[]=[];
 for(const g of (gr as GameRow[]).slice(0,100)){
  if(g.filled===null||!Number.isSafeInteger(g.filled)||g.filled<0)throw Error('Saved capacity unavailable');
  const config=decodeSettings(g.options_json||''),choices=[...config.times.map(value=>({value,label:value,status:'yes' as const})),...config.answers];
  const accountAnswers=new Map<string,HomeResponse>(),accountWait=new Map<string,HomeWaitlist>();
  for(const a of answers.get(g.id)||[]){
   if(accountAnswers.has(a.user_id))throw Error('Duplicate saved account RSVP');
   const status=choices.find(c=>c.value===a.choice)?.status||a.status;
   accountAnswers.set(a.user_id,{id:a.id,status,choice:a.choice,seat_number:status==='yes'?a.seat_number:null});
  }
  for(const w of waits.get(g.id)||[]){if(accountWait.has(w.user_id))throw Error('Duplicate saved waitlist');accountWait.set(w.user_id,{status:w.status,expires_at:w.status==='waiting'?null:w.expires_at});}
  const people=new Set((roster.get(g.id)||[]).map(x=>x.user_id));
  if(!people.has(viewerId))throw Error('Membership changed');
  const own=(players.get(g.id)||[]).filter(p=>p.user_id===viewerId);
  if(own.length>1)throw Error('Duplicate saved player');
  // Account-linked roster and authorised guest accounts form one set.
  // Legacy/unlinked responses cannot safely be assigned to these people
  // by name: disclose them separately rather than count anyone twice.
  const unknown=(unlinked.get(g.id)||[])[0]?.total;
  const held=(seats.get(g.id)||[]).map(x=>x.seat_number);
  let breakdown:AttendanceBreakdown|null=null;
  if(Number.isSafeInteger(unknown)&&unknown!>=0&&held.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=g.seats)){
   const b={confirmed:0,unanswered:0,declined:0,tentative:0,waitlisted:0,total:people.size,reserved_seats:new Set(held).size,unlinked:unknown!};
   let consistent=true;
   for(const person of people){
    const a=accountAnswers.get(person),w=accountWait.get(person);
    if(w&&a?.status==='yes'){consistent=false;break}
    if(w)b.waitlisted++;else if(!a)b.unanswered++;else if(a.status==='yes')b.confirmed++;else if(a.status==='no')b.declined++;else if(a.status==='maybe')b.tentative++;else {consistent=false;break}
   }
   if(consistent)breakdown=b;
  }
  const policy=publicGamePolicy(g.options_json,g.scheduled_at,now);
  games.push({id:g.id,event_id:roomId,scheduled_at:g.scheduled_at,status:g.status,seats:g.seats,available:Math.max(0,g.seats-g.filled),choices,answer:accountAnswers.get(viewerId)||null,registered:own.length===1,assigned_seat:own[0]?.seat_number??null,waitlist:accountWait.get(viewerId)||null,deadline_at:policy.deadline_at,deadline_closed:policy.deadline_closed,attendance:breakdown});
 }
 return verifyHomeAttendance({event_id:roomId,viewer_id:viewerId,role,checked_at:now,complete:gr.length<=100,games},{roomId,memberId:viewerId,role});
}
