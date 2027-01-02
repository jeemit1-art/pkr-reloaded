// Readiness is advisory, never a new start authorization rule.
export type ReadinessItem={label:string;detail:string;state:'checked'|'review'|'unknown';destination:'session'|'attendance'|'seats'|'structure'|'equipment'|'approvals'|'connection'};
type Session={id:string;event_id:string;scheduled_at:number;status:string;seats:number;location:string|null;format?:string;players:{user_id:string;seat_number:number|null}[]};
type Board={game:{id:string;status:string;seats:number;scheduled_at:number};event:{id:string};guests:{id:string;status:string;seat_number:number|null}[];players:{seat_number:number}[]};
function seats(values:(number|null)[],capacity:number){
 const selected=values.filter(x=>x!==null);
 if(selected.some(x=>!Number.isSafeInteger(x)||x!<1||x!>capacity)||new Set(selected).size!==selected.length)return null;
 return selected as number[];
}
export function reviewReadiness(game:Session,board:Board|null,pending:number|null=null){
 const items:ReadinessItem[]=[];
 const add=(label:string,detail:string,state:ReadinessItem['state'],destination:ReadinessItem['destination'])=>items.push({label,detail,state,destination});
 const capacity=Number.isSafeInteger(game.seats)&&game.seats>=2&&game.seats<=15?game.seats:null;
 add('Venue',game.location?.trim()?'Saved venue recorded':'Venue not recorded',game.location?.trim()?'checked':'review','session');
 add('Seat capacity',capacity===null?'Saved capacity requires review':capacity+' places saved',capacity===null?'unknown':'checked','session');
 const a=capacity===null?null:seats(game.players.map(p=>p.seat_number),capacity);
 const b=board&&board.game.id===game.id&&board.event.id===game.event_id&&board.game.scheduled_at===game.scheduled_at&&board.game.status===game.status&&board.game.seats===game.seats&&Array.isArray(board.guests)&&Array.isArray(board.players)&&new Set(board.guests.map(g=>g.id)).size===board.guests.length&&board.guests.every(g=>['yes','no','maybe'].includes(g.status))?board:null;
 const r=capacity!==null&&b?seats(b.guests.filter(g=>g.status==='yes').map(g=>g.seat_number),capacity):null;
 const ba=capacity!==null&&b?seats(b.players.map(p=>p.seat_number),capacity):null;
 const confirmed=b?b.guests.filter(g=>g.status==='yes').length:null;
 add('RSVP responses',confirmed===null?'Saved response evidence unavailable':confirmed+' confirmed · '+b!.guests.filter(g=>g.status==='maybe').length+' maybe · '+b!.guests.filter(g=>g.status==='no').length+' declined',confirmed===null?'unknown':capacity!==null&&confirmed>capacity?'review':'checked','attendance');
 const uniquePlayers=new Set(game.players.map(p=>p.user_id)).size===game.players.length;
 const union=a&&r&&ba&&uniquePlayers?new Set([...a,...ba,...r]).size:null;
 const assignmentsAgree=a&&ba&&JSON.stringify([...a].sort((x,y)=>x-y))===JSON.stringify([...ba].sort((x,y)=>x-y));
 add('Seat assignments',a===null||!uniquePlayers?'Saved assignments require review':a.length+' assigned seats',a===null||!uniquePlayers?'review':!b||!assignmentsAgree?'unknown':'checked','seats');
 add('Reserved seats',r===null?'Reservations unavailable or invalid':r.length+' unique RSVP reservations',r===null?'unknown':'checked','attendance');
 add('Combined seat use',union===null?'Combined occupancy not verified':union+' / '+capacity+' unique seat numbers in use',union===null||!assignmentsAgree?'unknown':'checked','seats');
 const validPending=pending!==null&&Number.isSafeInteger(pending)&&pending>=0;
 add('Membership approvals',!validPending?'Review saved approval requests':pending===0?'No pending requests in loaded roster':pending+' pending requests to review',!validPending?'unknown':pending===0?'checked':'review','approvals');
 const tournament=['tournament','rebuy','freezeout'].includes(game.format||'');
 add('Game structure',tournament?'Review saved blind stages, starting stack and payouts':game.format==='cash'?'Cash game; confirm table settings':'Saved format not established',tournament||game.format==='cash'?'review':'unknown',tournament?'structure':'session');
 add('Physical chip inventory','Review actual stock and starting stacks; not inferred from seats','review','equipment');
 add('Connection','Check current device connection before opening the table','review','connection');
 return items;
}
