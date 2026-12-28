import type {RoomDetail,RoomMember,Player} from './api';
import type {Profile} from './club-tools';
import type {Leader} from './records';
import {avatars,unpackProfile} from './club-tools.ts';
export type HistoryLink={from_user_id:string;to_user_id:string;from_name:string;to_name:string;created_at:number;created_by:string};
export type HistoryName={id:string;event_id:string;display_name:string;games_played:number};
export type AdminData={room:RoomDetail;leaders:Leader[];links:HistoryLink[];hidden:string[];known:string[]};
export type Change={kind:'merge';from:string;to:string}|{kind:'undo';link:HistoryLink}|{kind:'visibility';name:string;hidden:boolean};
export const nameKey=(s:string)=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=300;
const refKey=(r:{game_id:string;user_id:string})=>JSON.stringify([r.game_id,r.user_id]);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const contacts=['none','whatsapp','sms','email'];
const nullable=(v:unknown):v is string|null=>v===null||typeof v==='string';
const photoOk=(s:string|null)=>s===null||s.length<=48000&&/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
const validText=(s:string|null,max:number,min=0)=>s===null||s.length>=min&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
export function normalPhone(s:string|null){const clean=(s||'').replace(/[()\s-]/g,'');if(!clean)return null;const n=/^04\d{8}$/.test(clean)?'+61'+clean.slice(1):/^614\d{8}$/.test(clean)?'+'+clean:clean;if(!/^\+[1-9]\d{7,14}$/.test(n)||n.startsWith('+61')&&!/^\+614\d{8}$/.test(n))throw Error('Enter a valid mobile number with country code.');return n}
export function checkedRoom(room:RoomDetail,me:Pick<Player,'id'>,roomId:string,viewer:string){
 if(me.id!==viewer||room.id!==roomId||!Array.isArray(room.members)||room.members.some(m=>!id(m.id)||!text(m.name)||!['host','cohost','member'].includes(m.role))||new Set(room.members.map(m=>m.id)).size!==room.members.length)throw Error('Saved account and club membership could not be verified.');
 const own=room.members.find(m=>m.id===viewer);if(!own)throw Error('Approved club membership required.');return {room,role:own.role,manager:['host','cohost'].includes(own.role)};
}
export function checkedProfiles(list:Profile[],viewer:string,manager:boolean){
 if(!Array.isArray(list)||new Set(list.map(p=>p?.profile_key)).size!==list.length||list.some(p=>!p||!text(p.profile_key)||!(/^member:[A-Za-z0-9_-]{1,100}$/.test(p.profile_key)||p.profile_key.startsWith('history:'))||!nullable(p.screen_name)||!nullable(p.avatar_data)||!nullable(p.avatar_emoji)||!nullable(p.phone)||!nullable(p.private_notes)||!contacts.includes(p.preferred_contact)||!photoOk(p.avatar_data)||p.avatar_emoji!==null&&!avatars.includes(p.avatar_emoji)||!integer(p.updated_at)||p.updated_at<0))throw Error('Invalid or duplicate saved profiles require review.');
 return list.map(p=>({...p,phone:manager||p.profile_key==='member:'+viewer?p.phone:null,preferred_contact:manager||p.profile_key==='member:'+viewer?p.preferred_contact:'none',private_notes:manager?p.private_notes:null}));
}
export function memberProfile(list:Profile[],viewer:string,manager:boolean,memberId:string){return unpackProfile(checkedProfiles(list,viewer,manager),memberId)}
export function cleanProfile(d:Profile,memberId:string,manager:boolean){const p={...d,screen_name:d.screen_name?.trim()||null,phone:normalPhone(d.phone),private_notes:manager?d.private_notes?.trim()||null:null};if(p.profile_key!=='member:'+memberId||!integer(p.updated_at)||p.updated_at<0||!validText(p.screen_name,40,2)||!validText(p.private_notes,500)||!photoOk(p.avatar_data)||p.avatar_emoji!==null&&!avatars.includes(p.avatar_emoji)||!contacts.includes(p.preferred_contact))throw Error('Check screen name, contact, avatar and notes.');return p}
export function sameProfileFields(a:Profile,b:Profile){return a.profile_key===b.profile_key&&a.screen_name===b.screen_name&&a.avatar_data===b.avatar_data&&a.avatar_emoji===b.avatar_emoji&&a.phone===b.phone&&a.preferred_contact===b.preferred_contact&&a.private_notes===b.private_notes}
export function checkRemoval(room:RoomDetail,viewer:string,target:RoomMember){if(room.members.find(m=>m.id===viewer)?.role!=='host'||target.id===viewer||target.role==='host'||!room.members.some(m=>m.id===target.id&&m.role===target.role&&m.name===target.name))throw Error('Only the club owner can remove another unchanged non-host member.')}
export function leaderSignature(rows:Leader[]){return JSON.stringify(rows.map(r=>({id:r.user_id,net:r.total_net,games:r.games_played,wins:r.games_won,review:!!r.identity_review_required,refs:r.source_game_players!.map(refKey).sort()})).sort((a,b)=>a.id.localeCompare(b.id)))}
export function checkLeaders(rows:Leader[]){
 if(!Array.isArray(rows))throw Error('Saved standings unavailable.');
 const ids=new Set<string>(),refs=new Set<string>();let count=0,net=0,wins=0;
 for(const r of rows){
  if(!text(r.user_id)||ids.has(r.user_id)||!text(r.display_name)||!integer(r.total_net)||!integer(r.games_played)||r.games_played<1||!integer(r.games_won)||r.games_won<0||r.games_won>r.games_played||!Array.isArray(r.source_game_players)||r.source_game_players.length!==r.games_played)throw Error('Saved standings contain invalid identity references.');
  ids.add(r.user_id);const games=new Set<string>();
  for(const ref of r.source_game_players){if(!ref||!text(ref.game_id)||!text(ref.user_id)||refs.has(refKey(ref))||games.has(ref.game_id))throw Error('Overlapping or duplicate saved player records.');refs.add(refKey(ref));games.add(ref.game_id)}
  count+=r.games_played;net+=r.total_net;wins+=r.games_won;
 }
 if(![count,net,wins].every(integer))throw Error('Saved standings exceed the supported integer range.');
 return {rows,refs:[...refs].sort(),count,net,wins}
}
export function sameSources(before:Leader[],after:Leader[]){const a=checkLeaders(before),b=checkLeaders(after);return a.count===b.count&&a.net===b.net&&a.wins===b.wins&&JSON.stringify(a.refs)===JSON.stringify(b.refs)}
export const linkKey=(l:HistoryLink)=>JSON.stringify([l.from_user_id,l.to_user_id,l.created_at,l.created_by]);
export function checkLinks(links:HistoryLink[]){if(!Array.isArray(links)||links.some(l=>!text(l.from_user_id)||!text(l.to_user_id)||l.from_user_id===l.to_user_id||!text(l.from_name)||!text(l.to_name)||!integer(l.created_at)||!text(l.created_by))||new Set(links.map(l=>l.from_user_id)).size!==links.length)throw Error('Saved identity links need review.');return links}
export function checkHidden(names:string[]){if(!Array.isArray(names)||names.some(n=>!text(n)||n!==nameKey(n))||new Set(names).size!==names.length)throw Error('Historical visibility records unavailable.');return names}
export function safePair(from:Leader|undefined,to:Leader|undefined,members:RoomMember[]){
 if(!from||!to||from.user_id===to.user_id)return 'Choose two different saved histories.';
 if(from.identity_review_required||to.identity_review_required)return 'An unresolved identity conflict requires review before linking.';
 if(members.some(m=>m.id===from.user_id))return 'A current member cannot be the duplicate source. Choose the historical identity as source.';
 if(from.source_game_players!.some(r=>to.source_game_players!.some(t=>t.game_id===r.game_id)))return 'Two separate seats appear in the same game. These histories cannot be combined.';
 if(!integer(from.total_net+to.total_net)||!integer(from.games_played+to.games_played))return 'Combined totals exceed the supported range.';
 return '';
}

export function checkAdmin(room:RoomDetail,me:Pick<Player,'id'>,roomId:string,viewer:string,leaders:Leader[],links:HistoryLink[],hidden:string[],known:HistoryName[]):AdminData{
 const access=checkedRoom(room,me,roomId,viewer);if(access.role!=='host'||!Array.isArray(known)||known.some(p=>!p||p.event_id!==roomId||!text(p.display_name)))throw Error('Club owner access and saved historical roster required.');
 return {room,leaders:checkLeaders(leaders).rows,links:checkLinks(links),hidden:checkHidden(hidden),known:[...new Set(known.map(p=>p.display_name))]};
}
export function adminSignature(a:AdminData){return JSON.stringify([a.room.id,a.room.members.map(m=>[m.id,m.name,m.role]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),leaderSignature(a.leaders),a.links.map(linkKey).sort(),[...a.hidden].sort(),[...a.known].sort()])}
export function mergePair(a:AdminData,from:string,to:string){const x=a.leaders.find(r=>r.user_id===from),y=a.leaders.find(r=>r.user_id===to),reason=safePair(x,y,a.room.members);if(reason||!x||!y)throw Error(reason||'Saved histories changed.');return {from:x,to:y}}
export function checkedUndo(a:AdminData,link:HistoryLink){if(!a.links.some(l=>linkKey(l)===linkKey(link))||a.links.some(l=>l.from_user_id!==link.from_user_id&&l.to_user_id===link.from_user_id))throw Error('Review dependent history links first.');return link}
export function checkedVisibility(a:AdminData,name:string,hidden:boolean){const n=nameKey(name);if(!text(n)||n.length>100||/[\x00-\x1f\x7f<>/\\]/.test(n)||a.room.members.some(m=>nameKey(m.name)===n)||hidden&&!a.known.some(x=>nameKey(x)===n)||a.hidden.includes(n)===hidden)throw Error('Historical roster changed. Review current saved names.');return n}
export function verifyMerge(before:AdminData,after:AdminData,from:Leader,to:Leader,ack:{ok:boolean;merge:HistoryLink;leaders:Leader[]}){
 const target=after.leaders.find(l=>l.user_id===to.user_id);
 if(!ack.ok||ack.merge?.from_user_id!==from.user_id||ack.merge?.to_user_id!==to.user_id||!sameSources(before.leaders,ack.leaders)||!after.links.some(l=>l.from_user_id===from.user_id&&l.to_user_id===to.user_id)||after.leaders.some(l=>l.user_id===from.user_id)||!target||target.total_net!==from.total_net+to.total_net||target.games_played!==from.games_played+to.games_played||target.games_won!==from.games_won+to.games_won||JSON.stringify(target.source_game_players!.map(refKey).sort())!==JSON.stringify([...from.source_game_players!,...to.source_game_players!].map(refKey).sort())||!sameSources(before.leaders,after.leaders)||leaderSignature(ack.leaders)!==leaderSignature(after.leaders))throw Error('Saved history link could not be reconciled.');
}
export function verifyUndo(before:AdminData,after:AdminData,link:HistoryLink,ack:{ok:boolean;leaders:Leader[]}){if(!ack.ok||after.links.some(l=>l.from_user_id===link.from_user_id)||!sameSources(before.leaders,ack.leaders)||!sameSources(before.leaders,after.leaders)||leaderSignature(ack.leaders)!==leaderSignature(after.leaders))throw Error('Saved undo could not be reconciled.')}
export function verifyVisibility(before:AdminData,after:AdminData,name:string,hidden:boolean,ack:{hidden_names:string[]}){const n=checkedVisibility(before,name,hidden),expected=new Set(before.hidden);if(hidden)expected.add(n);else expected.delete(n);const keys=[...expected].sort();if(JSON.stringify(checkHidden(ack.hidden_names).slice().sort())!==JSON.stringify(keys)||JSON.stringify(after.hidden.slice().sort())!==JSON.stringify(keys)||leaderSignature(before.leaders)!==leaderSignature(after.leaders))throw Error('Saved visibility update could not be verified.')}
