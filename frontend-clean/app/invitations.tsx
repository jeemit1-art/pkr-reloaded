'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {sameOriginReview,productionWorkspace,workspaceOrigin,invitationOrigins} from './review-scope';
import {inviteApi,invitationToken,scopeText,inviteDate,type InviteCreate,type InviteScope,type InviteAudience,type InvitationCentreData,type InvitationItem,type ShareInvite,type Inbox,type GuestGame} from '@domain/invitation-api';
import {api,getToken} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {approvalScope,approvalSource,approvalOutcome,type ApprovalQueue,type ApprovalRequest} from '@domain/approval-queue-contract';
import {PrivateQR} from './private-entry';

const staging=workspaceOrigin;
const allowedOrigins=new Set(invitationOrigins);
function privateLink(raw:string){try{const u=new URL(raw);return allowedOrigins.has(u.origin)&&invitationToken(raw)?u.href:null}catch{return null}}
function whatsappLink(raw?:string){if(!raw)return null;try{const u=new URL(raw);return u.origin==='https://wa.me'&&!u.username&&!u.password&&/^\/[0-9]*$/.test(u.pathname)?u.href:null}catch{return null}}
function Panel({title,sub,children,action}:{title:string;sub?:string;children:ReactNode;action?:ReactNode}){return <section className="panel"><header className="section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{action}</header>{children}</section>}
function validateCentre(v:InvitationCentreData,roomId:string){if(!v||!Array.isArray(v.items)||!Array.isArray(v.members)||!Array.isArray(v.games)||!Array.isArray(v.claims)||!Array.isArray(v.phone_claims)||v.items.some(i=>i.event_id!==roomId||!i.id)||new Set(v.items.map(i=>i.id)).size!==v.items.length)throw Error('Invitation records could not be verified.');return v}
type Decision={kind:'revoke';id:string;name:string;scope:InviteScope};
const recipient=(i:InvitationItem)=>i.recipient||'Private invitation';
function ApprovalQueuePanel({roomId,memberId}:{roomId:string;memberId:string}){
 const [queue,setQueue]=useState<ApprovalQueue|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [review,setReview]=useState<{request:ApprovalRequest;approve:boolean}|null>(null),[verified,setVerified]=useState(false);
 const scope=roomId+':'+memberId,scopeRef=useRef(scope),active=useRef(false),lock=useRef(false),sequence=useRef(0);scopeRef.current=scope;
 useEffect(()=>{active.current=true;setQueue(null);setReview(null);setVerified(false);setNotice('');setError('');setLoading(true);
  const current=()=>active.current&&scopeRef.current===scope;
  async function refresh(){
   if(lock.current)return;const run=++sequence.current;
   try{const result=await api.events.approvalQueue(roomId,memberId);if(current()&&run===sequence.current&&!lock.current){setQueue(result);setError('');setLoading(false)}}
   catch(e){if(current()&&run===sequence.current&&!lock.current){setQueue(null);setReview(null);setVerified(false);setError(e instanceof Error?e.message:'Approval records unavailable.');setLoading(false)}}
  }
  void refresh();const changed=()=>void refresh(),timer=window.setInterval(changed,15000);window.addEventListener('focus',changed);window.addEventListener('pkr:approval-queue-changed',changed);
  return()=>{active.current=false;sequence.current++;window.clearInterval(timer);window.removeEventListener('focus',changed);window.removeEventListener('pkr:approval-queue-changed',changed)}
 },[roomId,memberId,scope,revision]);
 async function decide(){
  if(!review||!verified||lock.current||!queue)return;
  const chosen=review,current=()=>active.current&&scopeRef.current===scope;
  lock.current=true;sequence.current++;setBusy(true);setNotice('');setError('');
  try{
   const after=await api.events.reviewApproval(roomId,memberId,chosen.request,chosen.approve,current);
   if(current()){setQueue(after);setNotice(approvalOutcome(chosen.request,chosen.approve))}
  }catch(e){if(current()){setQueue(null);setError((e instanceof Error?e.message:'Decision not confirmed.')+' Refresh the saved queue before retrying.')}}
  finally{lock.current=false;if(current()){setBusy(false);setReview(null);setVerified(false);setRevision(n=>n+1)}}
 }
 return <Panel title="Membership approvals" sub="Earlier and unified requests, verified against the same private host queue." action={<button className="btn link" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh requests</button>}>
  {notice&&<p role="status" className="notice">{notice}</p>}
  {loading?<p role="status">Checking pending requests…</p>:error?<p role="alert" className="notice">{error}</p>:queue&&<><p><strong>{queue.count} awaiting approval</strong></p>{!queue.count?<p className="empty">{!queue.sources.legacy_phone&&!queue.sources.unified?'Invitation sources are not enabled in this environment.':'No saved requests awaiting review.'}</p>:<div className="rows">{queue.requests.map(r=><div className="row" key={r.id}><span className="copy"><strong>{r.name}</strong><small>{approvalSource(r)} · {approvalScope(r)} · {r.role}</small><small>Intended for {r.expected_member}{r.phone?' · '+r.phone:''}{r.recovery?' · Recover original account':r.rejoin?' · Rejoin original account':''}{r.game_id?' · Game '+r.game_id:''}</small></span><span className="actions">{[true,false].map(approve=><button key={String(approve)} className={'btn small'+(approve?' primary':'')} disabled={busy||!!review} onClick={()=>{setReview({request:r,approve});setVerified(false);setNotice('')}}>{approve?r.source==='phone'?'Approve phone access':'Approve':'Decline'}</button>)}</span></div>)}</div>}</>}
  {review&&<section className="panel" aria-label="Review access decision"><h3>Review access decision</h3><p>{review.approve?'Approve':'Decline'} {review.request.name} · {approvalScope(review.request)} · {review.request.role}</p><label className="row"><span className="copy">I verified the intended person using the original contact, account and requested access. I have not inferred an account match from a name or phone number.</span><input type="checkbox" className="workspace-checkbox" aria-label="I verified identity and access" checked={verified} disabled={busy} onChange={e=>setVerified(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!verified||busy} onClick={()=>void decide()}>Confirm decision</button><button className="btn" disabled={busy} onClick={()=>{setReview(null);setVerified(false)}}>Cancel decision</button></div></section>}
 </Panel>
}

export function InvitationDesk({roomId,memberId,mode,initialGame,existing,host}:{roomId:string;memberId:string;mode:'Invitations'|'Approvals';initialGame?:string;existing:string;host:boolean}){
 const [data,setData]=useState<InvitationCentreData|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[scope,setScope]=useState<InviteScope>(initialGame?'game':'club'),[game,setGame]=useState(initialGame||''),[audience,setAudience]=useState<InviteAudience>('account'),[role,setRole]=useState<'member'|'cohost'>('member'),[selected,setSelected]=useState<string[]>([]),[name,setName]=useState(''),[contact,setContact]=useState(''),[hours,setHours]=useState('48'),[limit,setLimit]=useState('10'),[search,setSearch]=useState(''),[shares,setShares]=useState<ShareInvite[]>([]),[pending,setPending]=useState<InviteCreate[]|null>(null),[decision,setDecision]=useState<Decision|null>(null),[verified,setVerified]=useState(false),[qr,setQr]=useState('');
 const alive=useRef(false),lock=useRef(false),attempt=useRef<InviteCreate[]|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function read(){await verifyAccess(roomId,memberId,'host');if(!(await inviteApi.capabilities()).enabled)throw Error('Unified invitations are unavailable for this club.');return validateCentre(await inviteApi.centre(roomId),roomId)}
 useEffect(()=>{let active=true;if(!host||mode!=='Invitations'){setLoading(false);return}setLoading(true);setData(null);setError('');void read().then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Invitation centre unavailable.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[roomId,memberId,host,mode,revision]);
 const refresh=async()=>{const v=await read();if(alive.current)setData(v);return v};
 const draftLocked=busy||pending!==null||attempt.current!==null;
 function changeScope(s:InviteScope){if(draftLocked)return;setScope(s);setRole('member');if(s!=='club'&&!game)setGame(data?.games[0]?.id||'')}
 function changeAudience(a:InviteAudience){if(draftLocked)return;setAudience(a);setRole('member');setSelected([]);setName('');setContact('')}
 function prepare(){
  if(!data||draftLocked)return;setError('');setNotice('');
  try{
   if(scope!=='club'&&!data.games.some(g=>g.id===game&&['scheduled','lobby'].includes(g.status)))throw Error('Choose an upcoming game in this club.');
   const expiry=Number(hours),uses=Number(limit);
   if(!Number.isInteger(expiry)||expiry<1||expiry>168||audience==='group'&&(!Number.isInteger(uses)||uses<1||uses>50))throw Error('Check expiry and the maximum number of recipients.');
   if(audience==='account'&&(!selected.length||selected.length>50||selected.some(id=>!data.members.some(m=>m.id===id&&m.role!=='host'))))throw Error('Choose up to 50 existing members.');
   if((audience==='phone'||audience==='email')&&(name.trim().length<2||name.trim().length>60||/[<>]/.test(name)||!contact.trim()))throw Error('Enter the intended recipient and contact details.');
   if(audience==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim()))throw Error('Enter a valid email address.');
   const common={scope,game_id:scope==='club'?null:game,role:scope==='club'&&audience!=='group'?role:'member' as const,audience,expires_hours:expiry};
   const list:InviteCreate[]=audience==='account'?selected.map(recipient_id=>({...common,recipient_id,request_id:crypto.randomUUID()})):[{...common,recipient_name:name.trim(),email:audience==='email'?contact.trim().toLowerCase():undefined,phone:audience==='phone'?contact.trim():undefined,max_uses:audience==='group'?uses:1,request_id:crypto.randomUUID()}];
   setPending(list);
  }catch(e){setError(e instanceof Error?e.message:'Check invitation details.')}
 }
 async function create(){
  const input=attempt.current||pending;if(!input?.length||lock.current||!host)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const before=await read();if(input.some(i=>i.scope!=='club'&&!before.games.some(g=>g.id===i.game_id&&['scheduled','lobby'].includes(g.status))||i.audience==='account'&&!before.members.some(m=>m.id===i.recipient_id&&m.role!=='host')))throw Error('A recipient or game is no longer available.');
   if(!alive.current)return;attempt.current=input;
   const result=await inviteApi.create(roomId,input);
   if(!Array.isArray(result.results)||result.results.length!==input.length||new Set(result.results.map(r=>r.request_id)).size!==input.length||result.results.some(r=>!input.some(i=>i.request_id===r.request_id)))throw Error('The invitation response could not be verified.');
   const after=await refresh();
   const accepted:ShareInvite[]=[],retry:InviteCreate[]=[];
   for(const i of input){const r=result.results.find(x=>x.request_id===i.request_id)!;const saved=after.items.find(x=>x.id===r.invitation?.id);
    if(r.ok&&r.invitation&&r.url&&privateLink(r.url)&&saved&&saved.event_id===roomId&&saved.game_id===(i.game_id||null)&&saved.scope===i.scope&&saved.role===i.role&&saved.audience===i.audience&&saved.state==='active'&&(i.audience!=='account'||saved.recipient_id===i.recipient_id))accepted.push(r);else retry.push(i);
   }
   if(alive.current){setShares(old=>[...old.filter(r=>!accepted.some(a=>a.request_id===r.request_id)),...accepted]);attempt.current=retry.length?retry:null;setPending(retry.length?retry:null);setNotice(accepted.length?accepted.length+' private invitation'+(accepted.length===1?'':'s')+' verified. No message has been sent.':'');if(retry.length)setError('Some invitations could not be verified. Retry the same request IDs to avoid duplicates.')}
  }catch(e){if(alive.current)setError((e instanceof Error?e.message:'Invitation creation could not be verified.')+(attempt.current?' Retry the same request; do not create a duplicate.':''))}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 function decide(d:Decision){setDecision(d);setVerified(false);setError('');setNotice('')}
 async function confirmDecision(){
  const d=decision;if(!d||!verified||lock.current||!host)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const before=await read(),item=before.items.find(i=>i.id===d.id);
   if(!item||item.scope!==d.scope||item.state!=='active')throw Error('The invitation is no longer active.');
   if(!alive.current)return;const response=await inviteApi.hostAction(roomId,d.id,'revoke');
   if(!response.ok)throw Error('Decision not acknowledged.');
   const after=await refresh();if(!after.items.some(i=>i.id===d.id&&i.state==='revoked'))throw Error('Saved decision could not be verified.');
   if(alive.current){setDecision(null);setVerified(false);setNotice('Unused invitation revoked. Accepted access remains separate.')}
  }catch(e){if(alive.current){setDecision(null);setVerified(false);setError((e instanceof Error?e.message:'Decision not verified.')+' Refresh saved requests before retrying.');setRevision(n=>n+1)}}
  finally{lock.current=false;if(alive.current)setBusy(false);window.dispatchEvent(new CustomEvent('pkr:approval-queue-changed',{detail:{roomId}}))}
 }
 async function copy(r:ShareInvite){if(!r.url||!r.invitation||!privateLink(r.url))return;try{await navigator.clipboard.writeText(r.url);setNotice('Link copied. No message has been sent.');await verifyAccess(roomId,memberId,'host');await inviteApi.hostAction(roomId,r.invitation.id,'share');await refresh()}catch{if(alive.current)setError('Copy or share tracking could not be confirmed. Select and copy the private link below.')}}
 if(!host)return <Panel title={mode==='Approvals'?'Membership approvals':'Invitations'} sub="Only the club host can issue or approve unified invitations."><a className="btn" href={existing}>Open existing authorised controls</a></Panel>;
 if(mode==='Approvals')return <ApprovalQueuePanel key={roomId+':'+memberId} roomId={roomId} memberId={memberId}/>;
 return <>{mode==='Invitations'&&<Panel title="Unified invitations" sub="Invite to the club, a single game, or both." action={<button className="btn link" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh invitations</button>}>{loading?<p role="status">Checking invitation access…</p>:data?<><div className="form"><div className="segment" role="group" aria-label="Invitation scope">{(['club','game','both'] as const).map(s=><button key={s} type="button" aria-pressed={s===scope} disabled={draftLocked} onClick={()=>changeScope(s)}>{scopeText(s)}</button>)}</div>{scope!=='club'&&<label className="field"><span>Game</span><select aria-label="Invitation game" disabled={draftLocked} value={game} onChange={e=>setGame(e.target.value)}><option value="">Choose upcoming game</option>{data.games.map(g=><option key={g.id} value={g.id}>{inviteDate(g.scheduled_at)} · {g.location||'Game'}</option>)}</select></label>}<label className="field"><span>Recipient type</span><select aria-label="Recipient type" disabled={draftLocked} value={audience} onChange={e=>changeAudience(e.target.value as InviteAudience)}><option value="account">Existing club members</option><option value="phone">Personal WhatsApp invitation</option><option value="email">Personal email invitation</option><option value="group">Group invitation — approval required</option></select></label>{audience==='account'?<><label className="field"><span>Find player</span><input aria-label="Find invitation recipient" value={search} disabled={draftLocked} onChange={e=>setSearch(e.target.value)}/></label><div className="rows">{data.members.filter(m=>m.role!=='host'&&m.name.toLowerCase().includes(search.toLowerCase())).map(m=><label className="row" key={m.id}><span className="copy"><strong>{m.name}</strong><small>{m.role}</small></span><input type="checkbox" className="workspace-checkbox" aria-label={'Invite '+m.name} checked={selected.includes(m.id)} disabled={draftLocked||selected.length>=50&&!selected.includes(m.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,m.id]:old.filter(x=>x!==m.id))}/></label>)}</div><small>{selected.length} selected · maximum 50</small></>:audience==='group'?<label className="field"><span>Maximum accepted players</span><input aria-label="Maximum accepted players" type="number" min={1} max={50} value={limit} disabled={draftLocked} onChange={e=>setLimit(e.target.value)}/></label>:<><label className="field"><span>Player name</span><input aria-label="Player name" maxLength={60} value={name} disabled={draftLocked} onChange={e=>setName(e.target.value)}/></label><label className="field"><span>{audience==='phone'?'WhatsApp mobile':'Email address'}</span><input aria-label={audience==='phone'?'WhatsApp mobile':'Email address'} type={audience==='phone'?'tel':'email'} value={contact} disabled={draftLocked} onChange={e=>setContact(e.target.value)}/></label></>}<div className="two-col"><label className="field"><span>Expires in</span><select aria-label="Invitation expiry" disabled={draftLocked} value={hours} onChange={e=>setHours(e.target.value)}>{['24','48','72','168'].map(h=><option key={h} value={h}>{h} hours</option>)}</select></label>{scope==='club'&&audience!=='group'&&<label className="field"><span>Role</span><select aria-label="Invitation role" disabled={draftLocked} value={role} onChange={e=>setRole(e.target.value as 'member'|'cohost')}><option value="member">Player</option><option value="cohost">Co-host (explicit)</option></select></label>}</div><p className="muted">Approval, membership and RSVP are separate. WhatsApp does not prove the recipient's identity. No message sends automatically.</p>{pending?<section className="panel" aria-label="Review invitation"><h3>Review invitation</h3><p>{pending.length} link{pending.length===1?'':'s'} · {scopeText(scope)} · {hours} hours · {pending[0].role}</p><div className="actions"><button className="btn primary" disabled={busy} onClick={()=>void create()}>{attempt.current?'Retry same request':'Confirm invitations'}</button>{!attempt.current&&<button className="btn" disabled={busy} onClick={()=>setPending(null)}>Edit details</button>}</div></section>:<button className="btn primary" disabled={busy} onClick={prepare}>Review invitation</button>}</div></>:<a className="btn" href={existing}>Open existing invitation controls</a>}</Panel>}
 {shares.filter(r=>r.invitation&&r.url&&privateLink(r.url)).map(r=><Panel key={r.invitation!.id} title={recipient(r.invitation!)} sub="Private invitation ready"><p>{r.message}</p><label className="field"><span>Private invitation link</span><input aria-label="Private invitation link" readOnly value={r.url}/></label><div className="actions"><button className="btn" onClick={()=>void copy(r)}>Copy link</button><button className="btn" aria-expanded={qr===r.url} onClick={()=>setQr(v=>v===r.url?'':r.url!)}>QR code</button>{whatsappLink(r.whatsapp_url)&&<a className="btn" href={whatsappLink(r.whatsapp_url)!} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}{r.email&&<a className="btn" href={'mailto:'+encodeURIComponent(r.email)+'?subject='+encodeURIComponent('PKR private invitation')+'&body='+encodeURIComponent(r.message||r.url!)}>Open email</a>}</div>{qr===r.url&&<PrivateQR url={r.url!}/>}<small>Share initiated is not proof of delivery.</small></Panel>)}
 {data&&mode==='Invitations'&&<Panel title="Invitation register" sub="Saved links and their current access state">{data.items.length?<div className="rows">{data.items.map(i=><div className="row" key={i.id}><span className="copy"><strong>{recipient(i)}</strong><small>{scopeText(i.scope)} · {i.state} · {i.accepted}/{i.max_uses} accepted</small></span>{i.state==='active'&&<button className="btn small" disabled={busy||!!pending||!!decision} onClick={()=>decide({kind:'revoke',id:i.id,name:recipient(i),scope:i.scope})}>Revoke link</button>}</div>)}</div>:<p className="empty">No saved invitations.</p>}</Panel>}
 {decision&&<Panel title="Review access decision"><p>Revoke unused link for {decision.name} · {scopeText(decision.scope)}</p><label className="row"><span className="copy">I verified the intended recipient, account and access scope.</span><input type="checkbox" className="workspace-checkbox" aria-label="I verified identity and access" checked={verified} disabled={busy} onChange={e=>setVerified(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!verified||busy} onClick={()=>void confirmDecision()}>Confirm decision</button><button className="btn" disabled={busy} onClick={()=>setDecision(null)}>Cancel decision</button></div></Panel>}
 {notice&&<p className="notice" role="status">{notice}</p>}{error&&<p className="notice" role="alert">{error}</p>}<p className="muted">Earlier invitation and contact recovery records remain available in the existing authorised workspace. <a className="btn link" href={existing}>Earlier records</a></p>
 </>
}
export function MyInvitations({memberId,openClub}:{memberId:string;openClub:(id:string)=>void}){
 const [items,setItems]=useState<Inbox['items']>([]),[games,setGames]=useState<GuestGame[]>([]),[input,setInput]=useState(''),[state,setState]=useState<'loading'|'ready'|'unavailable'>('loading'),[error,setError]=useState(''),[retry,setRetry]=useState(0),[opening,setOpening]=useState(false);const openingLock=useRef(false),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{let live=true;setState('loading');setItems([]);setGames([]);setError('');void(async()=>{if((await api.auth.me()).id!==memberId||!(await inviteApi.capabilities()).enabled)throw Error('Invitation access unavailable');const [i,g]=await Promise.all([inviteApi.inbox(),inviteApi.myGames()]);if(!Array.isArray(i.items)||!Array.isArray(g.games))throw Error('Invalid inbox');if(live){setItems(i.items);setGames(g.games);setState('ready')}})().catch(()=>{if(live)setState('unavailable')});return()=>{live=false}},[memberId,retry]);
 async function open(){
  if(openingLock.current)return;
  const raw=input.trim(),token=invitationToken(raw);
  if(!token||!(/^[a-f0-9]{64}$/.test(raw)||privateLink(raw))){setError('Use a valid private PKR invitation link.');return}
  if(!navigator.onLine){setError('Reconnect before opening a private invitation.');return}
  const session=getToken();if(!session){setError('Restore your original account before opening an invitation.');return}
  openingLock.current=true;setOpening(true);setError('');
  try{
   const me=await api.auth.me();if(me.id!==memberId||getToken()!==session)throw Error('The signed-in account changed. Reopen your invitation inbox.');
   if(alive.current)window.location.assign('/invitations/accept/'+encodeURIComponent(token));
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not verify your account.')}
  finally{openingLock.current=false;if(alive.current)setOpening(false)}
 }
 return <div className="form"><label className="field"><span>Paste invitation link</span><input className="input" aria-label="Paste invitation link" placeholder="Paste your private invitation" autoComplete="off" spellCheck={false} maxLength={512} disabled={opening} value={input} onChange={e=>{setInput(e.target.value);setError('')}}/></label><small>Received a QR invitation? Use your phone camera to open the private link, or copy the link into this field. {productionWorkspace?'Use an invitation issued for your PKR account.':'A staging invitation is required here.'} Opening the link does not accept membership.</small><div className="actions"><button className="btn" disabled={opening} onClick={()=>void open()}>{opening?'Checking account…':'Open invitation'}</button><button className="btn" disabled={opening} onClick={()=>setRetry(n=>n+1)}>Refresh invitations</button></div>{state==='loading'?<p role="status">Checking your invitations…</p>:state==='unavailable'?<p className="notice">Saved invitation records are unavailable. <a className="btn link" href={staging+'/dashboard#my-invitations'}>Open existing inbox</a></p>:<div className="rows">{items.map(i=><div className="row" key={i.id}><span className="copy"><strong>{i.club}</strong><small>{scopeText(i.scope)} · {i.revoked_at||i.expires_at<=Date.now()/1000&&i.status==='pending'?'Closed':i.status}</small></span>{i.status==='accepted'&&i.scope!=='game'&&<button className="btn small" onClick={()=>openClub(i.event_id)}>Open club</button>}</div>)}{games.map(g=><a className="row" key={g.id} href={'/invited-games/'+encodeURIComponent(g.id)}><span className="copy"><strong>{g.club}</strong><small>{inviteDate(g.scheduled_at)} · {g.status}</small></span><span className="pill">Guest game</span></a>)}{!items.length&&!games.length&&<p className="empty">No saved invitations or guest games.</p>}</div>}{error&&<p role="alert" className="notice">{error}</p>}<small>Guest access does not grant club membership. {sameOriginReview?(productionWorkspace?'Acceptance and guest-only RSVP open through the original secure routes.':'Acceptance and guest-only RSVP open through the original staging routes.'):'Acceptance and guest-only RSVP now open in this workspace.'} Approved sign-in and device recovery still use the existing secure routes.</small></div>
}
