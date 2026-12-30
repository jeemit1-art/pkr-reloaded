// N03: Pure, read-only routing contract. Mirrored byte-for-byte in the Worker
// and native package; the three packages do not depend on each other's runtime.
// Never treat a push payload or a saved target as permission to read a record.
export type AlertArea='home'|'games'|'rsvp'|'results'|'payments'|'approvals'|'invitations'|'players'|'host-request'|'account'|'invited-game';
export type AlertInput={kind:unknown;eventId:unknown;gameId?:unknown;target?:unknown};
export type AlertRoom={id:string;role?:string;status?:string};
export type AlertGame={id:string;event_id:string;status:string;results_token?:string|null};
export type AlertIntent={roomId:string;area:AlertArea;gameId?:string;resultToken?:string};
export type ResolvedAlert=Omit<AlertIntent,'resultToken'>&{path:string;status?:string;notice?:string};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const kinds:Readonly<Record<string,AlertArea>>=Object.freeze({
 game_scheduled:'rsvp',game_reminder:'rsvp',game_changed:'rsvp',game_cancelled:'games',
 rsvp_confirmed:'rsvp',rsvp_changed:'rsvp',waitlist_offer:'rsvp',
 buyin:'games',rebuy:'games',cashout:'games',game_settled:'results',
 settlement_request:'payments',payment_status:'payments',payment_reminder:'payments',
 join_request:'approvals',member_joined:'players',member_approved:'home',player_request:'host-request',
 approval:'approvals',test:'account',pkr_update:'home',general:'home'
});
export const supportedAlertKinds=Object.keys(kinds);
export const unavailableAlert='This alert is no longer available for your approved club or game. Refresh your alerts, check your sign-in or contact the host.';
function invalid():never{throw Error(unavailableAlert)}
// Only parse existing first-party paths. No URL normalization, arbitrary
// query parameters, encoded path separators, external redirects or bearer URLs
// are passed through to a destination. Legacy result tokens are matched only
// against the authenticated club's saved game list, never used to navigate.
function readTarget(value:unknown,roomId:string):{area?:AlertArea;gameId?:string;resultToken?:string}{
 if(value===undefined||value===null||value==='')return {};
 if(typeof value!=='string'||value.length>2048||!value.startsWith('/')||value.startsWith('//')||/[\\\x00-\x20\x7f]/.test(value))return invalid();
 const hash=value.indexOf('#');if(hash!==-1&&value.slice(hash)!=='#settings-notifications')return invalid();
 const parts=(hash===-1?value:value.slice(0,hash)).split('?');if(parts.length>2||parts[0].includes('%'))return invalid();
 const path=parts[0],query:Record<string,string>=Object.create(null);
 if(parts[1])for(const pair of parts[1].split('&')){
  const match=/^([A-Za-z]+)=([^=&]+)$/.exec(pair);if(!match||Object.prototype.hasOwnProperty.call(query,match[1]))return invalid();
  try{query[match[1]]=decodeURIComponent(match[2])}catch{return invalid()}
 }
 const allowed=(keys:string[])=>Object.keys(query).every(k=>keys.includes(k));
 if(query.room!==undefined&&query.room!==roomId||query.group!==undefined&&query.group!==roomId||query.game!==undefined&&!id(query.game))return invalid();
 let match=path.match(/^\/invited-games\/([A-Za-z0-9_-]{1,128})$/);
 if(match)return allowed([])&&hash===-1?{area:'invited-game',gameId:match[1]}:invalid();
 match=path.match(/^\/games\/results\/([A-Za-z0-9_-]{1,256})$/);
 if(match)return allowed([])&&hash===-1?{area:'results',resultToken:match[1]}:invalid();
 match=path.match(/^\/games\/([A-Za-z0-9_-]{1,128})(?:\/(rsvp|lobby|play|tv))?$/);
 if(match){if(['results','live'].includes(match[1])||!allowed(['room','view'])||query.view&&query.view!=='settlements'||hash!==-1)return invalid();return {area:query.view==='settlements'?'payments':match[2]==='rsvp'?'rsvp':'games',gameId:match[1]}}
 match=path.match(/^\/events\/([A-Za-z0-9_-]{1,128})$/);
 if(match){if(match[1]!==roomId||!allowed(['tab','view','game','gamesView','room'])||hash!==-1)return invalid();
  if(query.tab==='members'){if(query.view&&!['invite','requests','roster'].includes(query.view))return invalid();return {area:query.view==='invite'?'invitations':query.view==='requests'?'approvals':'players'}}
  if(query.tab==='night')return {area:'rsvp',gameId:query.game};
  if(query.tab==='games')return {area:'games',gameId:query.game};
  if(query.tab==='leaderboard')return {area:'results'};
  if(query.tab||query.view||query.game)return invalid();return {area:'home'};
 }
 if(!allowed(['room','group','game','view'])||query.view&&!['history','overview'].includes(query.view))return invalid();
 if(hash!==-1&&path!=='/account')return invalid();
 const areas:Record<string,AlertArea>={'/dashboard':'home','/instant':'home','/payments':'payments','/results':'results','/insights':'results','/schedule':'games','/account':'account','/account/notifications':'account','/install':'account'};
 const area=areas[path];if(!area)return invalid();return {area,gameId:query.game};
}
export function planNotification(input:AlertInput):AlertIntent{
 if(!id(input.eventId)||typeof input.kind!=='string'||!Object.prototype.hasOwnProperty.call(kinds,input.kind))return invalid();
 const roomId=input.eventId,target=readTarget(input.target,roomId);
 const explicit=input.gameId===undefined||input.gameId===null||input.gameId===''?undefined:input.gameId;
 if(explicit!==undefined&&!id(explicit)||explicit&&target.gameId&&explicit!==target.gameId)return invalid();
 const gameId=explicit||target.gameId;
 let area=kinds[input.kind];
 if(target.area==='invited-game'){if(input.kind!=='waitlist_offer')return invalid();area='invited-game'}
 else if(input.kind==='join_request'&&target.area==='invitations')area='invitations';
 else if(['general','pkr_update'].includes(input.kind)&&target.area)area=target.area;
 // Known types keep their semantic destination, including old event-only
 // saved targets and previously emitted result-token URLs.
 if(target.area==='approvals'||target.area==='invitations'||target.area==='host-request'){
  if(!['approvals','invitations','host-request'].includes(area))return invalid();
 }
 if(target.resultToken&&!['results','payments','games'].includes(area))return invalid();
 if(area==='invited-game'&&!gameId)return invalid();
 return {roomId,area,...(gameId?{gameId}:{}),...(target.resultToken?{resultToken:target.resultToken}:{})};
}
export function notificationPath(intent:Omit<AlertIntent,'resultToken'>):string{
 const {roomId,area,gameId}=intent,r=encodeURIComponent(roomId),g=gameId?encodeURIComponent(gameId):'';
 switch(area){
 case 'invited-game':return '/invited-games/'+g;
 case 'rsvp':return g?'/games/'+g+'/rsvp':'/events/'+r+'?tab=night';
 case 'games':return g?'/games/'+g:'/events/'+r+'?tab=games';
 case 'results':return g?'/games/'+g:'/results?room='+r+'&view=history';
 case 'payments':return g?'/games/'+g+'?view=settlements':'/payments?room='+r;
 case 'approvals':return '/events/'+r+'?tab=members&view=requests';
 case 'invitations':return '/events/'+r+'?tab=members&view=invite';
 case 'players':return '/events/'+r+'?tab=members&view=roster';
 case 'host-request':return '/events/'+r+'?tab=night'+(g?'&game='+g:'');
 case 'account':return '/account?room='+r+'#settings-notifications';
 default:return '/dashboard?room='+r;
 }
}
export function canonicalNotificationPath(input:AlertInput):string|null{
 try{const v=planNotification(input);if(v.resultToken&&!v.gameId)return null;return notificationPath(v)}catch{return null}
}
export async function resolveNotification(input:AlertInput,rooms:readonly AlertRoom[],readGames:(room:string)=>Promise<readonly AlertGame[]>,readInvited?:(game:string)=>Promise<{game:{id:string;event_id:string;status?:string};club_access:boolean;waitlist?:{status:string;expires_at:number|null}|null}>):Promise<ResolvedAlert>{
 if(!Array.isArray(rooms))return invalid();
 const plan=planNotification(input),matches=rooms.filter(r=>r.id===plan.roomId&&r.status!=='ended'&&['host','cohost','member'].includes(r.role||''));
 if(matches.length!==1)return invalid();
 const room=matches[0];
 if(['approvals','invitations'].includes(plan.area)&&room.role!=='host'||plan.area==='host-request'&&!['host','cohost'].includes(room.role||''))return invalid();
 let {roomId,area,gameId}=plan,status:string|undefined,notice:string|undefined;
 if(area==='invited-game'){
  if(!readInvited||!gameId)return invalid();
  try{const saved=await readInvited(gameId);if(saved?.game?.id!==gameId||saved.game.event_id!==roomId||saved.club_access!==true)return invalid();status=saved.game.status;
  }catch{return invalid()}
  // Offer expiry is independent of the underlying game membership. The game
  // page itself rechecks availability and never claims a seat on navigation.
 }else if(gameId||plan.resultToken){
  let list:readonly AlertGame[];
  try{list=await readGames(roomId)}catch{return invalid()}
  if(!Array.isArray(list)||list.some(g=>!g||!id(g.id)||g.event_id!==roomId)||new Set(list.map(g=>g.id)).size!==list.length)return invalid();
  const games=list.filter(g=>(!gameId||g.id===gameId)&&(!plan.resultToken||g.results_token===plan.resultToken));
  if(games.length!==1||!['scheduled','lobby','active','settled','cancelled'].includes(games[0].status))return invalid();
  gameId=games[0].id;const currentStatus:string=games[0].status;status=currentStatus;
  if(area==='rsvp'&&!['scheduled','lobby'].includes(currentStatus)){area=status==='settled'?'results':'games';notice='RSVPs are closed. Review the saved game status instead.'}
  if(area==='payments'&&status!=='settled'||area==='results'&&status!=='settled')return invalid();
 }else if(['rsvp','games','results','payments','host-request'].includes(area))notice='This older alert has no exact game reference. Review the verified club records.';
 const resolved={roomId,area,...(gameId?{gameId}:{}),...(status?{status}:{}),...(notice?{notice}:{})};
 return {...resolved,path:notificationPath(resolved)};
}
// Native notification routing must not unmount any Games or offline workspace.
export function deferNativeAlert(screen:string,lost:boolean,busy:boolean,dirty:boolean):boolean{return screen==='games'||lost||busy||dirty}

// New device alerts open the existing notification inbox as an authenticated
// routing checkpoint. Only a canonical route (never a results bearer token)
// is encoded. Previously delivered notifications retain their old click path.
export function notificationInboxPath(input:AlertInput):string|null{
 try{
  const intent=planNotification(input);
  if(intent.resultToken&&!intent.gameId)return null;
  const target=notificationPath(intent);
  const q='open=1&kind='+encodeURIComponent(String(input.kind))+'&room='+encodeURIComponent(intent.roomId)+(intent.gameId?'&game='+encodeURIComponent(intent.gameId):'')+'&target='+encodeURIComponent(target);
  return '/account/notifications?'+q;
 }catch{return null}
}
export function parseNotificationQuery(entries:readonly (readonly [string,string])[]):AlertInput|null{
 const q:Record<string,string>=Object.create(null);
 for(const [key,value] of entries){if(!['open','kind','room','game','target'].includes(key)||Object.prototype.hasOwnProperty.call(q,key))return null;q[key]=value}
 if(q.open!=='1'||!q.kind||!q.room||!q.target)return null;
 const input={kind:q.kind,eventId:q.room,gameId:q.game,target:q.target};
 const canonical=canonicalNotificationPath(input);
 return canonical===q.target?input:null;
}
export type NativeAlertDestination={screen:'home'|'games'|'players'|'results'|'payments'|'account';gameView?:'sessions'|'rsvps'|'history';peopleView?:'directory'|'approvals'|'invitations';accountView?:'notifications';gameId?:string;resultId?:string;invitedGameId?:string;paymentScope?:'mine'};
export function nativeNotificationDestination(v:ResolvedAlert):NativeAlertDestination{
 switch(v.area){
 case 'invited-game':return {screen:'home',invitedGameId:v.gameId};
 case 'account':return {screen:'account',accountView:'notifications'};
 case 'approvals':return {screen:'players',peopleView:'approvals'};
 case 'invitations':return {screen:'players',peopleView:'invitations'};
 case 'players':return {screen:'players',peopleView:'directory'};
 case 'payments':return {screen:'payments',paymentScope:'mine'};
 case 'results':return {screen:'results',resultId:v.gameId};
 case 'rsvp':return {screen:'games',gameView:'rsvps',gameId:v.gameId};
 case 'games':case 'host-request':
  if(v.status==='settled')return {screen:'results',resultId:v.gameId};
  if(v.status==='cancelled')return {screen:'games',gameView:'history'};
  return {screen:'games',gameView:'sessions',gameId:v.gameId};
 default:return {screen:'home'};
 }
}
