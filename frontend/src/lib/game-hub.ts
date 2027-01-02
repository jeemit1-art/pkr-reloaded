// Read-only projections of saved session data. Never infer a payment,
 // match a guest to a member by name, or substitute invented activity.
export type HubPlayer={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;settled_at?:number|null};
export type HubGuest={id:string;display_name:string;status:string;seat_number:number|null;arrival_option:string;updated_at?:number};
export type HubBoard={guests:HubGuest[];players:{display_name:string;seat_number:number}[]};
export const safeMoney=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export const safeNet=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
export function hubSeats(capacity:unknown,players:HubPlayer[],board:HubBoard|null){
 const count=typeof capacity==='number'&&Number.isSafeInteger(capacity)&&capacity>0&&capacity<=100?capacity:0;
 const seats=Array.from({length:count},(_,i)=>({number:i+1,players:players.filter(p=>p.seat_number===i+1),reservations:board?.guests.filter(g=>g.status==='yes'&&g.seat_number===i+1)||[],boardPlayers:board?.players.filter(p=>p.seat_number===i+1)||[]}));
 return seats.map(s=>({...s,occupied:!!(s.players.length||s.boardPlayers.length),reserved:!!s.reservations.length,conflict:s.players.length>1||s.reservations.length>1||s.boardPlayers.length>1}));
}
export function hubTotals(players:HubPlayer[],saved:boolean){
 const participants=players.filter(p=>safeMoney(p.buy_ins)&&p.buy_ins>0);
 const invalidCount=players.some(p=>!safeMoney(p.buy_ins));
 const completeIn=players.every(p=>safeMoney(p.buy_in_total)&&((p.buy_ins>0&&p.buy_in_total>0)||(p.buy_ins===0&&p.buy_in_total===0)));
 const completeOut=players.every(p=>safeMoney(p.cashout)||(!saved&&p.cashout===null)||(saved&&p.buy_ins===0&&p.cashout===null));
 const sum=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);return Number.isSafeInteger(n)?n:null};
 const totalIn=players.length&&!invalidCount&&completeIn?sum(players.map(p=>Number(p.buy_in_total))):null;
 const totalOut=players.length&&!invalidCount&&completeOut?sum(players.map(p=>p.cashout===null?0:Number(p.cashout))):null;
 const cashouts=participants.filter(p=>safeMoney(p.cashout)).length;
 return {participants:participants.length,cashouts,missingCashouts:participants.length-cashouts,totalIn,totalOut,bank:totalIn!==null&&totalOut!==null&&safeNet(totalIn-totalOut)?totalIn-totalOut:null,net:saved&&players.length&&players.every(p=>safeNet(p.net))?sum(players.map(p=>Number(p.net))):null};
}
export function hubFilter(p:HubPlayer,filter:string,saved:boolean){
 return filter==='all'||filter==='seated'&&p.seat_number!==null||filter==='bought-in'&&safeMoney(p.buy_ins)&&p.buy_ins>0||filter==='cashed-out'&&safeMoney(p.cashout)||filter==='pending'&&p.buy_ins>0&&p.cashout===null||saved&&filter==='positive'&&safeNet(p.net)&&p.net>0||saved&&filter==='negative'&&safeNet(p.net)&&p.net<0;
}

/** Export only a saved upcoming session, without tokens, notes, player details,
 * payments or an invented end time. */
type CalendarGame={id:string;scheduled_at:number;status:string;location:string|null};
const calendarEscape=(value:string)=>value.replace(/\\/g,'\\\\').replace(/\r\n|\n|\r/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
const calendarUtc=(epoch:number)=>{
 if(!Number.isSafeInteger(epoch)||epoch<=0||epoch>253402300799)throw Error('Invalid game date');
 return new Date(epoch*1000).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
};
function calendarFold(line:string){
 let current='',size=0;const result:string[]=[];
 for(const ch of line){const cp=ch.codePointAt(0)!,bytes=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;if(size+bytes>75){result.push(current);current=' ';size=1;}current+=ch;size+=bytes;}
 result.push(current);return result.join('\r\n');
}
export type CalendarExportOptions={durationMinutes?:number;origin?:string};
export function gameCalendarText(game:CalendarGame,club:string,now=Math.floor(Date.now()/1000),options:CalendarExportOptions={}){
 if(!game.id||!/^[a-zA-Z0-9_-]{1,128}$/.test(game.id)||!['scheduled','lobby'].includes(game.status))throw Error('Only a saved upcoming game can be exported.');
 const rows=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PKR//Game schedule//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+game.id+'@mypkr.app','DTSTAMP:'+calendarUtc(now),'DTSTART:'+calendarUtc(game.scheduled_at),'SUMMARY:'+calendarEscape(club+' · Poker night')];
 if(options.durationMinutes!==undefined){if(!Number.isSafeInteger(options.durationMinutes)||options.durationMinutes<15||options.durationMinutes>1440)throw Error('Choose a calendar duration of 15–1,440 minutes.');rows.push('DTEND:'+calendarUtc(game.scheduled_at+options.durationMinutes*60));}
 if(options.origin){const u=new URL(options.origin);if(u.origin!==options.origin||u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))||u.username||u.password)throw Error('Invalid calendar link origin.');rows.push('URL:'+u.origin+'/games/'+game.id);}
 if(game.location)rows.push('LOCATION:'+calendarEscape(game.location));
 rows.push('DESCRIPTION:Open PKR for the latest saved game details and RSVP.','END:VEVENT','END:VCALENDAR');
 return rows.map(calendarFold).join('\r\n')+'\r\n';
}
export function downloadGameCalendar(game:CalendarGame,club:string,durationMinutes?:number){
 const file=new Blob([gameCalendarText(game,club,Math.floor(Date.now()/1000),{durationMinutes,origin:window.location.origin})],{type:'text/calendar;charset=utf-8'});
 const url=URL.createObjectURL(file);
 const a=document.createElement('a');a.href=url;a.download='pkr-game.ics';document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
