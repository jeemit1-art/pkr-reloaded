'use client';
import {Avatar} from './workspace-avatar';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {api,fmt,type RoomPlayerProfile,type RoomPlayerProfileInput,type EventDetail,type EventMember,type LeaderboardEntry,type RoomPlayerMerge} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {historyChoices,historyLinkDate,historyNetLabel} from '@domain/player-admin-display';

const presets=['♠️','♥️','♣️','♦️','🃏','😎','👑','🎲','🐯','🦊','🐻','🦁','🐼','🔥','⭐','🎯'];
const nameKey=(s:string)=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const contacts=['none','whatsapp','sms','email'] as const;
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const nullable=(v:unknown)=>v===null||typeof v==='string';
const photoOk=(s:string|null)=>s===null||s.length<=48000&&/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
const money=(n:number)=>(n>0?'+':'')+fmt(n);
function Panel({title,sub,action,children}:{title:string;sub?:string;action?:ReactNode;children:ReactNode}){return <section className="panel"><header className="section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{action}</header>{children}</section>}
function verifyRoom(room:EventDetail,roomId:string){if(room.id!==roomId||!Array.isArray(room.members)||room.members.some(m=>!text(m.id)||!text(m.name)||!['host','cohost','member'].includes(m.role))||new Set(room.members.map(m=>m.id)).size!==room.members.length)throw Error('Saved membership could not be verified.');return room}
function profileData(p:RoomPlayerProfile):RoomPlayerProfileInput{return {profile_key:p.profile_key,screen_name:p.screen_name,avatar_data:p.avatar_data,avatar_emoji:p.avatar_emoji,phone:p.phone,preferred_contact:p.preferred_contact,private_notes:p.private_notes}}
function defaultProfile(key:string):RoomPlayerProfileInput{return {profile_key:key,screen_name:null,avatar_data:null,avatar_emoji:null,phone:null,preferred_contact:'none',private_notes:null}}
function normalPhone(s:string|null){const clean=(s||'').replace(/[()\s-]/g,'');if(!clean)return null;const n=/^04\d{8}$/.test(clean)?'+61'+clean.slice(1):/^614\d{8}$/.test(clean)?'+'+clean:clean;if(!/^\+[1-9]\d{7,14}$/.test(n)||n.startsWith('+61')&&!/^\+614\d{8}$/.test(n))throw Error('Enter a valid mobile number, including country code for international numbers.');return n}
function validText(s:string|null,max:number,min=0){return s===null||s.length>=min&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s)}
async function readProfiles(roomId:string,memberId:string,manager:boolean){
 const access=await verifyAccess(roomId,memberId);
 const canManage=manager&&['host','cohost'].includes(access.role||'');
 const result=await api.events.profiles(roomId);
 if(!Array.isArray(result.profiles))throw Error('Room profiles unavailable.');
 const profiles:Record<string,RoomPlayerProfile>={};
 for(const p of result.profiles){
  if(!p||!text(p.profile_key)||!['member:','history:'].some(k=>p.profile_key.startsWith(k))||Object.prototype.hasOwnProperty.call(profiles,p.profile_key)||!nullable(p.screen_name)||!nullable(p.avatar_data)||!nullable(p.avatar_emoji)||!nullable(p.phone)||!nullable(p.private_notes)||!contacts.includes(p.preferred_contact)||!photoOk(p.avatar_data)||p.avatar_emoji!==null&&!presets.includes(p.avatar_emoji)||!integer(p.updated_at)||p.updated_at!<0)throw Error('An invalid saved profile requires review.');
  const own=p.profile_key==='member:'+memberId;
  profiles[p.profile_key]={...p,phone:canManage||own?p.phone:null,preferred_contact:canManage||own?p.preferred_contact:'none',private_notes:canManage?p.private_notes:null};
 }
 return profiles;
}
export function useRoomProfiles(roomId:string,memberId:string,manager:boolean){
 const [profiles,setProfiles]=useState<Record<string,RoomPlayerProfile>>({}),[retry,setRetry]=useState(0),[error,setError]=useState(false);
 useEffect(()=>{let live=true;setProfiles({});setError(false);void readProfiles(roomId,memberId,manager).then(v=>{if(live)setProfiles(v)}).catch(()=>{if(live)setError(true)});return()=>{live=false}},[roomId,memberId,manager,retry]);
 return {profiles,error,refresh:()=>setRetry(n=>n+1),adopt:(p:RoomPlayerProfile)=>setProfiles(old=>({...old,[p.profile_key]:p}))}
}
async function reducePhoto(file:File){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('Choose a JPEG, PNG or WebP image smaller than 5 MB.');
 const url=URL.createObjectURL(file);
 try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Photo could not be opened.'));img.src=url});
  const square=Math.min(image.naturalWidth,image.naturalHeight);
  if(square<1||image.naturalWidth*image.naturalHeight>40000000)throw Error('Choose a smaller photo.');
  for(const [size,quality] of [[128,.68],[96,.57]]){
   const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Photo conversion unavailable.');
   ctx.fillStyle='#11332e';ctx.fillRect(0,0,size,size);ctx.drawImage(image,(image.naturalWidth-square)/2,(image.naturalHeight-square)/2,square,square,0,0,size,size);
   const output=canvas.toDataURL('image/jpeg',quality);if(photoOk(output))return output;
  }
  throw Error('Choose a simpler photo.');
 }finally{URL.revokeObjectURL(url)}
}
export function MemberProfile({roomId,memberId,player,manager,host,onSaved,onRoster}:{roomId:string;memberId:string;player:EventMember;manager:boolean;host:boolean;onSaved:(p:RoomPlayerProfile)=>void;onRoster:(room:EventDetail)=>void}){
 const key='member:'+player.id,canEdit=manager||memberId===player.id,canRemove=host&&player.id!==memberId&&player.role!=='host';
 const [saved,setSaved]=useState<RoomPlayerProfile|null>(null),[draft,setDraft]=useState<RoomPlayerProfileInput>(()=>defaultProfile(key)),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[photoBusy,setPhotoBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0),[removing,setRemoving]=useState(false),[confirm,setConfirm]=useState(false);
 const active=useRef(false),lock=useRef(false);useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{let live=true;setReady(false);setError('');setNotice('');setRemoving(false);setConfirm(false);void readProfiles(roomId,memberId,manager).then(profiles=>{if(live){const p=profiles[key]||null;setSaved(p);setDraft(p?profileData(p):defaultProfile(key));setReady(true)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Saved profile unavailable.')});return()=>{live=false}},[roomId,memberId,key,manager,retry]);
 const changed=JSON.stringify(draft)!==JSON.stringify(saved?profileData(saved):defaultProfile(key));
 function change<K extends keyof RoomPlayerProfileInput>(k:K,v:RoomPlayerProfileInput[K]){setDraft(d=>({...d,[k]:v}));setNotice('');setError('')}
 async function save(e:FormEvent){
  e.preventDefault();if(!ready||!canEdit||!changed||lock.current||photoBusy||removing)return;
  let next:RoomPlayerProfileInput;
  try{next={...draft,screen_name:draft.screen_name?.trim()||null,phone:normalPhone(draft.phone),private_notes:manager?draft.private_notes?.trim()||null:null};if(!validText(next.screen_name,40,2)||!validText(next.private_notes,500)||!photoOk(next.avatar_data)||!contacts.includes(next.preferred_contact)||next.avatar_emoji!==null&&!presets.includes(next.avatar_emoji))throw Error('Check screen name, contact preference, avatar and private notes.')}
  catch(e){setError(e instanceof Error?e.message:'Check profile details.');return}
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{
   await verifyAccess(roomId,memberId,memberId===player.id&&!manager?'member':'manager');
   const before=await readProfiles(roomId,memberId,manager),current=before[key]||null;
   if((current?.updated_at??0)!==(saved?.updated_at??0)||JSON.stringify(current?profileData(current):defaultProfile(key))!==JSON.stringify(saved?profileData(saved):defaultProfile(key)))throw Error('The saved profile changed. Reload before editing.');
   const club=verifyRoom(await api.events.get(roomId),roomId);if(!club.members.some(m=>m.id===player.id&&m.role===player.role))throw Error('Membership changed. Reload before editing.');
   if(!active.current)return;
   const payload={...next,expected_updated_at:current?.updated_at??0};
   const ack=await api.events.saveProfile(roomId,payload);
   if(!ack.ok||ack.profile?.profile_key!==key)throw Error('Profile save not acknowledged.');
   const after=(await readProfiles(roomId,memberId,manager))[key];
   if(!after||JSON.stringify(profileData(after))!==JSON.stringify(next))throw Error('Saved profile could not be verified.');
   if(active.current){setSaved(after);setDraft(profileData(after));onSaved(after);setNotice('Room profile saved and verified.')}
  }catch(e){if(active.current){setReady(false);setError((e instanceof Error?e.message:'Profile update could not be verified.')+' Reload the saved profile before retrying.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function remove(){
  if(!canRemove||!confirm||!removing||lock.current)return;lock.current=true;setBusy(true);setNotice('');setError('');
  try{
   await verifyAccess(roomId,memberId,'host');const before=verifyRoom(await api.events.get(roomId),roomId),target=before.members.find(m=>m.id===player.id);
   if(!target||target.id===memberId||target.role==='host'||target.role!==player.role||target.name!==player.name)throw Error('Selected membership changed. Review the current roster.');
   if(!active.current)return;const ack=await api.events.removeMember(roomId,player.id) as {ok?:boolean};if(!ack?.ok)throw Error('Membership removal not acknowledged.');
   const after=verifyRoom(await api.events.get(roomId),roomId);
   if(after.members.some(m=>m.id===player.id)||!after.members.some(m=>m.id===memberId&&m.role==='host')||before.members.filter(m=>m.id!==player.id).some(m=>!after.members.some(n=>n.id===m.id&&n.role===m.role)))throw Error('Saved membership removal could not be verified.');
   if(active.current)onRoster(after);
  }catch(e){if(active.current){setReady(false);setRemoving(false);setConfirm(false);setError((e instanceof Error?e.message:'Membership update could not be verified.')+' Refresh the roster before retrying.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <><Panel title="Room profile" sub="Display settings are separate from recorded results and account identity." action={<button className="btn link" disabled={busy||photoBusy} onClick={()=>setRetry(n=>n+1)}>Reload profile</button>}>{ready?<form className="form" onSubmit={save}><div className="profile-head"><Avatar name={player.name} emoji={draft.avatar_emoji} src={draft.avatar_data} linkedSrc={player.avatar_url}/><div><strong>{player.name}</strong><small>{player.role==='host'?'Host':player.role==='cohost'?'Co-host':'Player'} · Original account</small></div></div>{canEdit&&<><div className="profile-presets" role="group" aria-label="Preset avatars">{presets.map(v=><button type="button" key={v} className={'btn'+(draft.avatar_emoji===v&&!draft.avatar_data?' primary':'')} aria-label={'Choose '+v+' avatar'} aria-pressed={draft.avatar_emoji===v&&!draft.avatar_data} disabled={busy||photoBusy||removing} onClick={()=>{setDraft(d=>({...d,avatar_emoji:v,avatar_data:null}));setNotice('')}}>{v}</button>)}</div><label className="field"><span>Upload profile photo</span><input className="input file-input" aria-label="Choose profile photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||photoBusy||removing} onChange={async e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(!file)return;setPhotoBusy(true);setError('');try{const output=await reducePhoto(file);if(active.current){setDraft(d=>({...d,avatar_data:output,avatar_emoji:null}));setNotice('')}}catch(e){if(active.current)setError(e instanceof Error?e.message:'Photo unavailable.')}finally{if(active.current)setPhotoBusy(false)}}}/><small>Photos are reduced locally before saving.</small></label><button type="button" className="btn" disabled={busy||photoBusy||removing} onClick={()=>{setDraft(d=>({...d,avatar_data:null,avatar_emoji:null}));setNotice('')}}>Use default avatar</button></>}<label className="field"><span>Screen name</span><input className="input" aria-label="Screen name" maxLength={40} disabled={!canEdit||busy||removing} value={draft.screen_name||''} placeholder={player.name} onChange={e=>change('screen_name',e.target.value)}/></label>{canEdit&&<><label className="field"><span>Mobile number (private)</span><input className="input" aria-label="Private mobile number" type="tel" maxLength={24} value={draft.phone||''} disabled={busy||removing} onChange={e=>change('phone',e.target.value)}/><small>Visible only to you and authorised managers. This does not verify a phone identity.</small></label><label className="field"><span>Preferred contact</span><select aria-label="Preferred contact" value={draft.preferred_contact} disabled={busy||removing} onChange={e=>change('preferred_contact',e.target.value as RoomPlayerProfileInput['preferred_contact'])}>{contacts.map(c=><option key={c} value={c}>{c==='none'?'Not specified':c==='whatsapp'?'WhatsApp':c==='sms'?'SMS':'Email'}</option>)}</select></label></>}{manager&&<label className="field"><span>Private host notes</span><textarea aria-label="Private host notes" maxLength={500} value={draft.private_notes||''} disabled={busy||removing} onChange={e=>change('private_notes',e.target.value)}/></label>}{canEdit&&<button className="btn primary" type="submit" disabled={!changed||busy||photoBusy||removing}>{busy?'Verifying…':'Save profile'}</button>}</form>:!error?<p role="status">Checking saved room profile…</p>:null}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</Panel>{canRemove&&<Panel title="Membership access" sub="Only the host may remove a member. Their historical results and payments remain unchanged.">{removing?<><p>Remove {player.name} ({player.role}) from this club?</p><label className="row"><span className="copy">I understand this removes club membership, not historical results or separately granted guest access.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm membership removal" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!confirm||busy} onClick={()=>void remove()}>Confirm removal</button><button className="btn" disabled={busy} onClick={()=>{setRemoving(false);setConfirm(false)}}>Cancel</button></div></>:<button className="btn" disabled={busy||photoBusy||!ready} onClick={()=>{setRemoving(true);setConfirm(false);setNotice('')}}>Remove club membership</button>}</Panel>}</>
}

const refKey=(r:{game_id:string;user_id:string})=>JSON.stringify([r.game_id,r.user_id]);
function leaderSignature(rows:LeaderboardEntry[]){return JSON.stringify(rows.map(r=>({id:r.user_id,net:r.total_net,games:r.games_played,wins:r.games_won,review:!!r.identity_review_required,refs:r.source_game_players!.map(refKey).sort()})).sort((a,b)=>a.id.localeCompare(b.id)))}
function checkLeaders(rows:LeaderboardEntry[]){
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
function sameSources(before:LeaderboardEntry[],after:LeaderboardEntry[]){const a=checkLeaders(before),b=checkLeaders(after);return a.count===b.count&&a.net===b.net&&a.wins===b.wins&&JSON.stringify(a.refs)===JSON.stringify(b.refs)}
const linkKey=(l:RoomPlayerMerge)=>JSON.stringify([l.from_user_id,l.to_user_id,l.created_at,l.created_by]);
function checkLinks(links:RoomPlayerMerge[]){if(!Array.isArray(links)||links.some(l=>!text(l.from_user_id)||!text(l.to_user_id)||l.from_user_id===l.to_user_id||!text(l.from_name)||!text(l.to_name)||!integer(l.created_at)||!text(l.created_by))||new Set(links.map(l=>l.from_user_id)).size!==links.length)throw Error('Saved identity links need review.');return links}
function checkHidden(names:string[]){if(!Array.isArray(names)||names.some(n=>!text(n)||n!==nameKey(n))||new Set(names).size!==names.length)throw Error('Historical visibility records unavailable.');return names}
function safePair(from:LeaderboardEntry|undefined,to:LeaderboardEntry|undefined,members:EventMember[]){
 if(!from||!to||from.user_id===to.user_id)return 'Choose two different saved histories.';
 if(from.identity_review_required||to.identity_review_required)return 'An unresolved identity conflict requires review before linking.';
 if(members.some(m=>m.id===from.user_id))return 'A current member cannot be the duplicate source. Choose the historical identity as source.';
 if(from.source_game_players!.some(r=>to.source_game_players!.some(t=>t.game_id===r.game_id)))return 'Two separate seats appear in the same game. These histories cannot be combined.';
 if(!integer(from.total_net+to.total_net)||!integer(from.games_played+to.games_played))return 'Combined totals exceed the supported range.';
 return '';
}
type AdminData={room:EventDetail;leaders:LeaderboardEntry[];links:RoomPlayerMerge[];hidden:string[];known:string[]};
type Pending={kind:'merge';from:string;to:string}|{kind:'undo';link:RoomPlayerMerge}|{kind:'visibility';name:string;hidden:boolean};
export function HistoryAdmin({roomId,memberId,onLeaders}:{roomId:string;memberId:string;onLeaders:(v:LeaderboardEntry[])=>void}){
 const [open,setOpen]=useState(false),[data,setData]=useState<AdminData|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[fromId,setFrom]=useState(''),[toId,setTo]=useState(''),[pending,setPending]=useState<Pending|null>(null),[confirmed,setConfirmed]=useState(false),[ready,setReady]=useState(false);
 const active=useRef(false),lock=useRef(false);useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function read(){
  await verifyAccess(roomId,memberId,'host');
  const [room,leaders,links,hidden,players]=await Promise.all([api.events.get(roomId),api.events.leaderboard(roomId),api.events.playerMerges(roomId),api.events.historicalVisibility(roomId),api.events.players(roomId)]);
  const club=verifyRoom(room,roomId);if(!club.members.some(m=>m.id===memberId&&m.role==='host')||!Array.isArray(players)||players.some(p=>p.event_id!==roomId||!text(p.display_name)))throw Error('Historical roster could not be verified.');
  return {room:club,leaders:checkLeaders(leaders).rows,links:checkLinks(links.merges),hidden:checkHidden(hidden.hidden_names),known:[...new Set(players.map(p=>p.display_name))]} as AdminData
 }
 async function refresh(){if(lock.current)return;lock.current=true;setBusy(true);setReady(false);setError('');setNotice('');setPending(null);setConfirmed(false);try{const fresh=await read();if(active.current){setData(fresh);setReady(true);onLeaders(fresh.leaders)}}catch(e){if(active.current)setError(e instanceof Error?e.message:'Historical records unavailable.')}finally{lock.current=false;if(active.current)setBusy(false)}}
 function choose(p:Pending){setPending(p);setConfirmed(false);setNotice('');setError('')}
 const from=data?.leaders.find(l=>l.user_id===fromId),to=data?.leaders.find(l=>l.user_id===toId),blocked=data?safePair(from,to,data.room.members):'';
 async function apply(){
  if(!pending||!confirmed||!data||!ready||lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const before=await read();
   if(leaderSignature(before.leaders)!==leaderSignature(data.leaders)||JSON.stringify(before.links.map(linkKey).sort())!==JSON.stringify(data.links.map(linkKey).sort())||JSON.stringify(before.hidden.slice().sort())!==JSON.stringify(data.hidden.slice().sort()))throw Error('Saved histories or visibility changed. Reload before updating.');
   if(!active.current)return;
   if(pending.kind==='merge'){
    const a=before.leaders.find(l=>l.user_id===pending.from),b=before.leaders.find(l=>l.user_id===pending.to),reason=safePair(a,b,before.room.members);
    if(reason||!a||!b)throw Error(reason||'Saved histories changed.');
    const ack=await api.events.mergePlayers(roomId,a,b);
    if(!ack.ok||ack.merge?.from_user_id!==a.user_id||ack.merge?.to_user_id!==b.user_id||!sameSources(before.leaders,ack.leaders))throw Error('History link acknowledgement could not be reconciled.');
    const after=await read(),target=after.leaders.find(l=>l.user_id===b.user_id);
    if(!after.links.some(l=>l.from_user_id===a.user_id&&l.to_user_id===b.user_id)||after.leaders.some(l=>l.user_id===a.user_id)||!target||target.total_net!==a.total_net+b.total_net||target.games_played!==a.games_played+b.games_played||target.games_won!==a.games_won+b.games_won||JSON.stringify(target.source_game_players!.map(refKey).sort())!==JSON.stringify([...a.source_game_players!,...b.source_game_players!].map(refKey).sort())||!sameSources(before.leaders,after.leaders)||leaderSignature(ack.leaders)!==leaderSignature(after.leaders))throw Error('Saved history link could not be verified.');
    if(active.current){setData(after);onLeaders(after.leaders);setFrom('');setTo('');setNotice('History link saved and reconciled. Game and payment records are unchanged.')}
   }else if(pending.kind==='undo'){
    const link=before.links.find(l=>linkKey(l)===linkKey(pending.link));if(!link||before.links.some(l=>l.from_user_id!==link.from_user_id&&l.to_user_id===link.from_user_id))throw Error('Review dependent history links first.');
    const ack=await api.events.undoPlayerMerge(roomId,link.from_user_id);if(!ack.ok||!sameSources(before.leaders,ack.leaders))throw Error('Undo acknowledgement could not be reconciled.');
    const after=await read();if(after.links.some(l=>l.from_user_id===link.from_user_id)||!sameSources(before.leaders,after.leaders)||leaderSignature(ack.leaders)!==leaderSignature(after.leaders))throw Error('Saved undo could not be verified.');
    if(active.current){setData(after);onLeaders(after.leaders);setNotice('History link removed and saved totals reconciled.')}
   }else{
    const name=nameKey(pending.name);
    if(before.room.members.some(m=>nameKey(m.name)===name)||pending.hidden&&!before.known.some(n=>nameKey(n)===name)||before.hidden.includes(name)===pending.hidden)throw Error('Historical roster changed. Review the current saved list.');
    const ack=await api.events.setHistoricalVisibility(roomId,pending.name,pending.hidden);
    if(checkHidden(ack.hidden_names).includes(name)!==pending.hidden)throw Error('Visibility update not acknowledged.');
    const after=await read();if(after.hidden.includes(name)!==pending.hidden||leaderSignature(before.leaders)!==leaderSignature(after.leaders))throw Error('Saved visibility update could not be verified.');
    if(active.current){setData(after);onLeaders(after.leaders);setNotice(pending.hidden?'Historical name archived. Saved results remain unchanged.':'Historical name restored. Saved results remain unchanged.')}
   }
   if(active.current){setPending(null);setConfirmed(false)}
  }catch(e){if(active.current){setReady(false);setPending(null);setConfirmed(false);setError((e instanceof Error?e.message:'Update could not be verified.')+' Refresh saved records before retrying. A previous request may have been applied.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const choices=data?historyChoices(data.leaders,data.room.members):[];
 const labelFor=(id:string)=>choices.find(c=>c.row.user_id===id)?.label||'Selected record unavailable';
 const historical=data?.known.filter(n=>!data.room.members.some(m=>nameKey(m.name)===nameKey(n))&&!data.hidden.includes(nameKey(n)))||[];
 return <Panel title="Historical player administration" sub="Host only · view and manage identity links without changing saved game or payment records." action={<button className="btn" aria-expanded={open} disabled={busy} onClick={()=>{if(open)setOpen(false);else{setOpen(true);void refresh()}}}>{open?'Close history administration':'Review historical players'}</button>}>{open&&<><div className="actions"><button className="btn link" disabled={busy} onClick={()=>void refresh()}>Refresh history records</button></div>{busy&&!data?<p role="status">Checking saved history…</p>:data&&<><section className="panel"><h3>Link duplicate histories</h3><p className="muted">Only combine records confirmed to belong to the same person. This changes standings, not account access or payment ownership.</p><div className="form"><label className="field"><span>Historical source</span><select aria-label="Historical source" value={fromId} disabled={busy||!ready||!!pending} onChange={e=>setFrom(e.target.value)}><option value="">Choose duplicate history</option>{choices.filter(({row})=>!data.room.members.some(m=>m.id===row.user_id)).map(({row,label})=><option key={row.user_id} value={row.user_id}>{label}</option>)}</select></label><label className="field"><span>Keep history under</span><select aria-label="Keep history under" value={toId} disabled={busy||!ready||!!pending} onChange={e=>setTo(e.target.value)}><option value="">Choose retained identity</option>{choices.map(({row,label})=><option key={row.user_id} value={row.user_id}>{label}</option>)}</select></label>{from&&to&&<>{blocked?<p className="notice">{blocked}</p>:<div className="kv"><div><span>Original source</span><b>{labelFor(from.user_id)}</b></div><div><span>Retained identity</span><b>{labelFor(to.user_id)}</b></div><div><span>Combined games</span><b>{from.games_played+to.games_played}</b></div><div><span>Combined wins</span><b>{from.games_won+to.games_won}</b></div><div><span>Combined saved net</span><b>{historyNetLabel(from.total_net+to.total_net)}</b></div></div>}<details className="history-audit-details"><summary>Selected record references</summary><small>Source: {from.user_id}</small><small>Retained: {to.user_id}</small></details></>}<button className="btn primary" disabled={!ready||busy||!!pending||!!blocked} onClick={()=>choose({kind:'merge',from:fromId,to:toId})}>Review history link</button></div></section><section className="panel"><h3>Saved history links</h3>{data.links.length?<div className="rows">{data.links.map(l=><div className="row" key={l.from_user_id}><div className="copy"><strong>{l.from_name} → {l.to_name}</strong><small>Standings link only</small><small>Recorded {historyLinkDate(l.created_at)} · By {data.room.members.find(m=>m.id===l.created_by)?.name||'Recorded account (name unavailable)'}</small><details className="history-audit-details"><summary>Technical audit details</summary><small>Original identity: {l.from_user_id}</small><small>Retained identity: {l.to_user_id}</small><small>Recorded by account: {l.created_by}</small></details></div><button className="btn" disabled={!ready||busy||!!pending} onClick={()=>choose({kind:'undo',link:l})}>Undo link</button></div>)}</div>:<p className="empty">No saved history links.</p>}</section><section className="panel"><h3>Historical roster visibility</h3><p className="muted">This name-based roster setting does not remove members, delete results or change the standings.</p>{historical.length?<div className="rows">{historical.map(n=><div className="row" key={n}><span className="copy"><strong>{n}</strong><small>Historical name</small></span><button className="btn" disabled={!ready||busy||!!pending} onClick={()=>choose({kind:'visibility',name:n,hidden:true})}>Archive {n}</button></div>)}</div>:<p className="empty">No unarchived historical names.</p>}<h3>Archived names</h3>{data.hidden.length?<div className="rows">{data.hidden.map(n=><div className="row" key={n}><strong>{n}</strong><button className="btn" disabled={!ready||busy||!!pending} onClick={()=>choose({kind:'visibility',name:n,hidden:false})}>Restore {n}</button></div>)}</div>:<p className="empty">No archived names.</p>}</section></>}{pending&&<section className="panel" aria-label="Review historical change"><h3>Confirm historical change</h3><p>{pending.kind==='merge'?'Link '+labelFor(pending.from)+' under '+labelFor(pending.to):pending.kind==='undo'?'Undo '+pending.link.from_name+' → '+pending.link.to_name:(pending.hidden?'Archive ':'Restore ')+pending.name}</p><label className="row"><span className="copy">{pending.kind==='merge'?'I have checked the original records and confirm these histories belong to the same person.':'I have reviewed the saved record and confirm this display-only change.'}</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm historical change" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!confirmed||!ready||busy} onClick={()=>void apply()}>Confirm change</button><button className="btn" disabled={busy} onClick={()=>{setPending(null);setConfirmed(false)}}>Cancel change</button></div></section>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</>}</Panel>
}
