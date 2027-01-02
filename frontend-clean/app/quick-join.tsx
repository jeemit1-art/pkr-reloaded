'use client';
import {useEffect,useRef,useState} from 'react';
import {inviteApi,invitationToken,type QuickJoinStatus} from '@domain/invitation-api';
import {verifyAccess} from './verified-actions';
import {workspaceOrigin} from './review-scope';
import {PrivateQR} from './private-entry';
export default function QuickJoinPanel({roomId,memberId,club}:{roomId:string;memberId:string;club:string}){
 const [value,setValue]=useState<QuickJoinStatus|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[large,setLarge]=useState(false),[manage,setManage]=useState(false),[retry,setRetry]=useState(0);
 const alive=useRef(false),lock=useRef(false);
 function verified(v:QuickJoinStatus){
  if(v.event_id!==roomId||typeof v.enabled!=='boolean'||!Number.isSafeInteger(v.pending)||v.pending<0)throw Error('Club QR could not be verified.');
  if(v.enabled){const u=new URL(v.url||'');if(u.origin!==workspaceOrigin||!invitationToken(u.href)||!v.id)throw Error('Club QR has an invalid address.')}
  else if(v.url!==null)throw Error('Disabled QR returned an address.');
  return v;
 }
 useEffect(()=>{let live=true;alive.current=true;setValue(null);setError('');setNotice('');(async()=>{
  await verifyAccess(roomId,memberId,'host');
  let v=verified(await inviteApi.quickJoin(roomId));
  if(!v.id)v=verified(await inviteApi.changeQuickJoin(roomId,'ensure'));
  await verifyAccess(roomId,memberId,'host');
  if(live)setValue(v);
 })().catch(e=>{if(live)setError(e instanceof Error?e.message:'Club QR unavailable.')});return()=>{live=false;alive.current=false}},[roomId,memberId,retry]);
 async function change(action:'disable'|'rotate'){
  if(!value?.id||lock.current)return;
  if(!window.confirm(action==='disable'?'Disable this club QR and close outstanding QR requests? Existing members keep access.':'Generate a new QR and close outstanding requests from the old code? Existing members keep access.'))return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{await verifyAccess(roomId,memberId,'host');const v=verified(await inviteApi.changeQuickJoin(roomId,action,value.id));await verifyAccess(roomId,memberId,'host');if(!alive.current)return;setValue(v);setLarge(false);if(action==='disable'&&v.enabled||action==='rotate'&&(!v.enabled||v.id===value.id))throw Error('QR changed in another session. Refresh.');setNotice(action==='disable'?'Club QR disabled. Existing memberships retained.':'New QR ready. The previous code is closed.')}
  catch(e){if(alive.current){setValue(null);setError(e instanceof Error?e.message:'QR action not confirmed. Refresh.')}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function copy(){if(!value?.url)return;try{await navigator.clipboard.writeText(value.url);setNotice('Club join link copied.')}catch{setNotice('Select and copy the join link below.');}}
 const url=value?.enabled?value.url:null;
 const share=url?'https://wa.me/?text='+encodeURIComponent('Join '+(club||'our poker club')+' on PKR. Scan or open the link, sign in with Google and request to join: '+url):'';
 return <section className="panel" data-testid="club-quick-join"><header className="section-head"><div><h2>Quick Join</h2><p>{club||'Your club'} · reusable club QR</p></div>{value&&<button className="btn link" onClick={()=>setManage(v=>!v)} aria-expanded={manage}>QR settings</button>}</header>
 {url?<><div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:24,flexWrap:'wrap'}}><PrivateQR url={url} reusable/><div style={{flex:'1 1 220px',minWidth:0}}><h3>Scan to join our club</h3><p>Open your phone camera, scan the code and sign in with Google. The host approves new members.</p><p><strong>{value?.pending||0}</strong> awaiting approval from this QR</p><div className="actions"><button className="btn primary" onClick={()=>setLarge(true)}>Show full-screen QR</button><button className="btn" onClick={()=>void copy()}>Copy join link</button><a className="btn" href={share} target="_blank" rel="noopener noreferrer">WhatsApp</a></div><label className="field"><span>Reusable club link</span><input readOnly value={url} onFocus={e=>e.currentTarget.select()}/></label></div></div>{large&&<div role="dialog" aria-modal="true" aria-label="Full-screen club QR" style={{position:'fixed',inset:0,zIndex:10000,background:'#fff',color:'#111',display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',padding:20,overflow:'auto'}}><h2>{club||'Join our poker club'}</h2><div style={{width:'min(80vw, 68vh, 520px)',maxWidth:'100%'}}><PrivateQR url={url} reusable large/></div><p>Scan · Google sign-in · Join club</p><div className="actions"><button className="btn primary" onClick={()=>setLarge(false)}>Close QR</button><button className="btn" onClick={()=>{const w=window.open('','_blank');if(!w){setNotice('Allow popups to print the QR.');return}const qr=document.querySelector('[role=dialog][aria-label="Full-screen club QR"] svg');if(!qr){w.close();return}const h=w.document.createElement('h1');h.textContent=club||'Join our poker club';w.document.body.append(h,w.document.importNode(qr,true));const p=w.document.createElement('p');p.textContent='Scan, sign in with Google and request membership.';w.document.body.append(p);w.print()}}>Print QR</button></div></div>}</>:value?<p>Quick Join is disabled. Existing members retain access.</p>:!error?<p role="status">Preparing your club QR…</p>:null}
 {value&&(manage||!url)&&<div className="actions"><button className="btn" disabled={busy} onClick={()=>void change('rotate')}>{url?'Regenerate QR':'Enable new QR'}</button>{url&&<button className="btn" disabled={busy} onClick={()=>void change('disable')}>Disable QR</button>}</div>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error} <button className="btn" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}</section>
}
