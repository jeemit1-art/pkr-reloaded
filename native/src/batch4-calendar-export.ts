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
