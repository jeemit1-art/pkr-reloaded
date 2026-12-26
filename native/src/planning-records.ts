// Scope and validation for the existing private club planning endpoints.
const integer=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const name=(v:unknown,max=180):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[<>\u0000-\u001f]/.test(v);
const date=(v:unknown)=>integer(v,1,253402300799);
export type DatePoll={id:string;event_id:string;title:string;options:number[];status:'open'|'closed';closes_at:number;selected_index:number|null;counts:number[];my_vote:number|null};
export type PollInput={title:string;options:number[];closes_at:number};
export type WaitStatus='waiting'|'offered'|'claimed'|'expired'|'withdrawn';
export type Waitlist={game_id:string;open:boolean;seats:number;filled:number;available:number;waiting:number;my_status:WaitStatus|null;my_offer_expires_at:number|null;queue?:{user_id:string;display_name:string;status:WaitStatus;created_at:number;expires_at:number|null}[]};
export type RequestKind='buyin'|'cashout'|'tournament_rebuy'|'addon';
export type RequestStatus='pending'|'approved'|'declined'|'resolved';
export type MemberRequest={id:string;game_id:string;user_id:string;member_name:string;kind:RequestKind;note:string|null;status:RequestStatus;created_at:number;updated_at:number};
export type RequestList={requests:MemberRequest[];can_manage:boolean;game_status:string};
export type LeaguePoints={first:number;second:number;third:number;other:number};
export type Season={id:string;event_id:string;name:string;starts_at:number;ends_at:number;points_first:number;points_second:number;points_third:number;points_other:number};
export type SeasonInput={name:string;starts_at:number;ends_at:number;points:LeaguePoints};
export type SeasonResult={season:Season;standings:{user_id:string;display_name:string;points:number;games_played:number;first_places:number;podiums:number;identity_review_required:boolean}[];settled_games:number;basis:string};
export const requestKinds:readonly RequestKind[]=['buyin','cashout','tournament_rebuy','addon'];
export const requestLabel:Record<RequestKind,string>={buyin:'Buy-in record',cashout:'Cash-out record',tournament_rebuy:'Rebuy record',addon:'Add-on record'};
const waitStatuses:readonly WaitStatus[]=['waiting','offered','claimed','expired','withdrawn'];
const requestStatuses:readonly RequestStatus[]=['pending','approved','declined','resolved'];
export function brisbaneTimestamp(input:string){
 const m=/^(\d{4})-(\d{2})-(\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(input.trim());
 if(!m)throw Error('Enter Brisbane time as YYYY-MM-DD HH:mm.');
 const normalized=m[1]+'-'+m[2]+'-'+m[3]+'T'+m[4]+':'+m[5];
 const ms=Date.parse(normalized+':00+10:00');
 if(!Number.isFinite(ms)||new Date(ms+36000000).toISOString().slice(0,16)!==normalized||ms<=0)throw Error('Choose a valid date and time.');
 return ms/1000
}
export function pollInput(title:string,options:string,closes:string,now=Math.floor(Date.now()/1000)):PollInput{
 const label=title.trim().replace(/\s+/g,' '),dates=options.split(/\r?\n/).filter(x=>x.trim()).map(brisbaneTimestamp).sort((a,b)=>a-b),deadline=brisbaneTimestamp(closes);
 if(!name(label,100)||label.length<3||dates.length<2||dates.length>5||new Set(dates).size!==dates.length||dates.some(d=>d<=now+1800||d>=now+366*86400)||deadline<now+900||deadline>=dates[0])throw Error('Choose 2–5 different future dates and a vote deadline before the first date (at least 15 minutes from now).');
 return {title:label,options:dates,closes_at:deadline}
}
export function verifyPolls(value:{polls:DatePoll[]},room:string){
 const polls=value?.polls;
 if(!Array.isArray(polls)||polls.length>15||new Set(polls.map(p=>p?.id)).size!==polls.length||polls.some(p=>!p||!id(p.id)||p.event_id!==room||!name(p.title,100)||!['open','closed'].includes(p.status)||!date(p.closes_at)||!Array.isArray(p.options)||p.options.length<2||p.options.length>5||p.options.some((d,i)=>!date(d)||(i>0&&d<=p.options[i-1]))||p.closes_at>=p.options[0]||!Array.isArray(p.counts)||p.counts.length!==p.options.length||p.counts.some(n=>!integer(n))||!(p.my_vote===null||integer(p.my_vote,0,p.options.length-1))||!(p.selected_index===null||integer(p.selected_index,0,p.options.length-1))))throw Error('Saved date polls could not be verified for this club.');
 return polls
}
export function verifyWaitlist(w:Waitlist,game:string,manager:boolean){
 if(!w||w.game_id!==game||typeof w.open!=='boolean'||!integer(w.seats,2,15)||!integer(w.filled)||!integer(w.available,0,w.seats)||w.available!==Math.max(0,w.seats-w.filled)||!integer(w.waiting)||!(w.my_status===null||waitStatuses.includes(w.my_status))||!(w.my_offer_expires_at===null||date(w.my_offer_expires_at))||(w.queue!==undefined&&(!Array.isArray(w.queue)||w.queue.length>40||(!manager&&w.queue.length>0)||new Set(w.queue.map(q=>q?.user_id)).size!==w.queue.length||w.queue.some(q=>!q||!id(q.user_id)||!name(q.display_name)||!['waiting','offered'].includes(q.status)||!date(q.created_at)||!(q.expires_at===null||date(q.expires_at))))))throw Error('Saved waitlist could not be verified for this game.');
 return w
}
export function verifyRequests(r:RequestList,game:string,member:string,manager:boolean){
 if(!r||typeof r.can_manage!=='boolean'||(!manager&&r.can_manage)||!['scheduled','lobby','active','settled','cancelled'].includes(r.game_status)||!Array.isArray(r.requests)||r.requests.length>80||new Set(r.requests.map(x=>x?.id)).size!==r.requests.length||r.requests.some(x=>!x||!id(x.id)||x.game_id!==game||!id(x.user_id)||(!r.can_manage&&x.user_id!==member)||!name(x.member_name)||!requestKinds.includes(x.kind)||!requestStatuses.includes(x.status)||!(x.note===null||typeof x.note==='string'&&x.note.length<=180&&!/[<>\u0000-\u001f]/.test(x.note))||!date(x.created_at)||!date(x.updated_at)))throw Error('Saved requests could not be verified for this account and game.');
 return r
}
export function requestNote(note:string){const n=note.trim();if(n.length>180||/[<>\u0000-\u001f]/.test(n))throw Error('Enter a short note of up to 180 characters.');return n}
function points(p:LeaguePoints){return [p.first,p.second,p.third,p.other].every(x=>integer(x,0,100))&&p.first>=p.second&&p.second>=p.third&&p.third>=p.other}
export function seasonInput(label:string,start:string,end:string,pointText:string):SeasonInput{
 const title=label.trim().replace(/\s+/g,' '),starts_at=brisbaneTimestamp(start),ends_at=brisbaneTimestamp(end),values=pointText.trim().split(/\s*[,/]\s*/);
 if(values.length!==4||values.some(x=>!/^\d{1,3}$/.test(x)))throw Error('Enter four whole-number points for first, second, third and other places.');
 const [first,second,third,other]=values.map(Number),p={first,second,third,other};
 if(!name(title,80)||title.length<3||ends_at<=starts_at||ends_at-starts_at>370*86400||!points(p))throw Error('Check the season name, period (up to 370 days) and descending points (0–100).');
 return {name:title,starts_at,ends_at,points:p}
}
function validSeason(s:Season,room:string){return !!s&&id(s.id)&&s.event_id===room&&name(s.name,80)&&date(s.starts_at)&&date(s.ends_at)&&s.ends_at>s.starts_at&&s.ends_at-s.starts_at<=370*86400&&points({first:s.points_first,second:s.points_second,third:s.points_third,other:s.points_other})}
export function verifySeasons(r:{seasons:Season[]},room:string){if(!Array.isArray(r?.seasons)||r.seasons.length>25||r.seasons.some(s=>!validSeason(s,room))||new Set(r.seasons.map(s=>s.id)).size!==r.seasons.length)throw Error('Saved seasons could not be verified.');return r.seasons}
export function verifySeasonResult(r:SeasonResult,room:string,season:string){
 if(!r||!validSeason(r.season,room)||r.season.id!==season||!integer(r.settled_games)||!Array.isArray(r.standings)||new Set(r.standings.map(s=>s?.user_id)).size!==r.standings.length||r.standings.some(s=>!s||!id(s.user_id)||!name(s.display_name)||!integer(s.points)||!integer(s.games_played)||!integer(s.first_places,0,s.games_played)||!integer(s.podiums,s.first_places,s.games_played)||typeof s.identity_review_required!=='boolean'))throw Error('Season standings could not be verified.');
 return r
}
