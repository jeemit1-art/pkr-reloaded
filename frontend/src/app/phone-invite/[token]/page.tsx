'use client';
import {useEffect,useRef,useState} from 'react';
import {useParams,useRouter} from 'next/navigation';
import {api,getToken,hasApprovedDeviceCredential,clearToken,rememberApprovedDevice} from '@/lib/api';
import {finishPhoneInvitation} from '@/lib/invitation-api';
import {playPkrSound} from '@/lib/sounds';
import {PkrEntryBrand} from '@/components/SavedRoleSurface';

type Preview={event_name:string;masked_phone:string;role:string;expires_at:number};

export default function PhoneInvite(){
 const {token}=useParams<{token:string}>();
 const router=useRouter();
 const [data,setData]=useState<Preview|null>(null);
 const [name,setName]=useState('');
 const [claim,setClaim]=useState('');
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState(false);
 const [checking,setChecking]=useState(false);
 const [error,setError]=useState('');
 const [needsHelp,setNeedsHelp]=useState(false);
 const checkingRef=useRef(false),completedRef=useRef(false);
 const existingAccount=()=>!!getToken()||hasApprovedDeviceCredential();

 useEffect(()=>{
   api.phoneInvites.preview(token).then(setData).catch(e=>setError(e.message||'Invitation expired or unavailable.'));
   try{const value=localStorage.getItem('pkr:join-claim:'+token);if(value)setClaim(value);}catch{}
 },[token]);

 async function ask(){
   setBusy(true);setError('');
   try{
     if(existingAccount())throw Error('An existing PKR account is saved. Recover or use that account first.');
     const result=await api.phoneInvites.requestApproval(token,name);
     try{localStorage.setItem('pkr:join-claim:'+token,result.claim);}catch{}
     setClaim(result.claim);
     setStatus('Request sent. When the host approves, this page can automatically finish joining your room. Keep this page open, or return on the same device and browser.');
   }catch(e:any){setError(e.message||'Unable to request group access.');}
   finally{setBusy(false);}
 }

 async function check(silent=false){
   if(!claim||checkingRef.current||completedRef.current)return;
   if(existingAccount()){setNeedsHelp(true);setError('A saved account or device credential is present. This invitation will not replace it.');return;}
   checkingRef.current=true;
   if(!silent){setChecking(true);setError('');}
   try{
     const result=await api.phoneInvites.completeApproval(claim,token);
     if(result.ok&&result.token){
       await finishPhoneInvitation(result.token,result.account_id);
       try{const rooms=await api.events.list();if(!rooms.some(r=>r.id===result.event_id&&['host','cohost','member'].includes(r.role||'')))throw Error('Restored club membership could not be verified.');}catch(e){if(getToken()===result.token)clearToken();throw e;}
       completedRef.current=true;
       // A successful membership claim is also a verified account login.
       // Remember this approved browser so returning players need not be re-approved.
       void rememberApprovedDevice().catch(()=>{});
       try{localStorage.removeItem('pkr:join-claim:'+token);}catch{}
       playPkrSound('approved');
       // Joining must succeed before any optional app installation. The
       // WhatsApp browser and iPhone Home Screen app have separate storage.
       setStatus('Approved! Opening your PKR dashboard — no installation needed…');
       router.replace('/dashboard?room='+encodeURIComponent(result.event_id));
     }else if(!silent){
       setStatus('Still waiting for your host. PKR will check again automatically.');
     }
   }catch(e:any){
     const reason=e?.message||'Could not complete joining. Retry Check approval now, or contact the host.';
     // A declined, expired or consumed claim cannot be fixed by endlessly
     // polling. Offer the returning-member recovery guide instead.
     if(/declin|no longer valid|expired|already redeemed|revoked|replaced|approved account cannot be verified|fresh recovery invitation/i.test(reason)){
       completedRef.current=true;
       try{localStorage.removeItem('pkr:join-claim:'+token);}catch{}
       setNeedsHelp(true);
       setStatus('This invitation cannot be completed. Your existing PKR account has not been deleted.');
     }
     setError(reason);
   }
   finally{checkingRef.current=false;if(!silent)setChecking(false);}
 }
 useEffect(()=>{
   if(!claim)return;
   const poll=()=>{if(document.visibilityState==='visible')void check(true);};
   poll();
   const timer=window.setInterval(poll,11000);
   window.addEventListener('focus',poll);
   document.addEventListener('visibilitychange',poll);
   return()=>{window.clearInterval(timer);window.removeEventListener('focus',poll);document.removeEventListener('visibilitychange',poll);};
 },[claim,token]);

 return <main className="pkr-onboarding pkr-role-surface pkr-access-surface pkr-phone-access" style={{maxWidth:590,margin:'24px auto',padding:'24px 18px 85px'}}>
   <PkrEntryBrand label="YOUR PRIVATE INVITATION" logo="/brand/pkr-powerplay-wordmark-compact.svg"/>
   <section className="pkr-onboard-pending" aria-label="Join your private poker room">
     <span className="pkr-eyebrow">YOUR PRIVATE POKER ROOM</span>
     <h1 style={{fontFamily:'var(--font-display),serif',fontSize:'clamp(26px,5vw,35px)',color:'var(--white)',margin:'7px 0'}}>
       {data?data.event_name:'Your private invitation'}
     </h1>
     <p>One private invitation, one host approval — then you can RSVP and view your game straight from WhatsApp. No download needed.</p>
     <p style={{fontSize:12,color:'var(--muted)',lineHeight:1.6}}>
       Played in this group before? Your host should choose <strong>Recover access</strong> for your existing account, not invite you as a new player.
     </p>
     <div className="pkr-onboard-steps" aria-label="Joining progress">
       <span className="complete">✓ QR or link opened</span>
       <span className={claim?'complete':'current'}>{claim?'✓ Request sent':'2 · Request access'}</span>
       <span className={claim?'current':''}>3 · Open your PKR dashboard</span>
     </div>
     {data&&<p style={{fontSize:12}}>Private invite for <strong style={{color:'var(--ivory)'}}>{data.masked_phone}</strong>
       {' · '}{data.role==='cohost'?'Co-host':'Player'} access</p>}
     {!claim&&<p style={{fontSize:12,color:'var(--muted)',lineHeight:1.7}}>
       You can join and RSVP now — no installation needed. Once you're in,
       you can add PKR to your phone if you want to.
     </p>}
     {needsHelp?
       <div className="pkr-pending-actions">
         <p>This private request is no longer active. Return to a signed-in browser if you have one,
           or ask your host to send a new recovery link for your original member account.</p>
         <a className="btn btn-primary" href="/mobile-login?help=recover"
           style={{display:'block',padding:13,textAlign:'center',textDecoration:'none'}}>Help me regain access to PKR</a>
       </div>
     :!claim?
       <form onSubmit={e=>{e.preventDefault();void ask();}} className="pkr-pending-actions">
         <label htmlFor="join-name" style={{color:'var(--ivory)',fontSize:13,fontWeight:600}}>What name will your host recognise?</label>
         <input id="join-name" value={name} maxLength={60} autoComplete="name"
           onChange={e=>setName(e.target.value)} placeholder="Your name"
           style={{padding:14,minHeight:46,background:'var(--bg3)',color:'var(--white)',border:'1px solid var(--border-hi)',borderRadius:8}}/>
         <button className="btn btn-primary" type="submit" disabled={busy||name.trim().length<2||!data}>
           {busy?'Sending request…':'Request access to this room →'}
         </button>
         <p>Your host must approve this request. Scanning the QR never gives automatic access or verifies your phone number.</p>
       </form>:
       <div className="pkr-pending-actions">
         <div style={{borderRadius:10,padding:13,background:'rgba(201,168,76,.09)',border:'1px solid rgba(201,168,76,.25)'}}>
           <strong style={{color:'var(--gold)',fontSize:14}}>◷ Join request submitted</strong>
           <p style={{marginBottom:0}}>Once the host approves your request, this same page finishes your secure membership.
             Host approval alone does not add you to the room. Keep this page open, or return through the original
             invite on the same phone and browser.</p>
         </div>
         <p>PKR checks about every 11 seconds while this page is open. You can also check manually.
            If you opened the link on another phone, browser or installed app, your private request may not carry over.
            Return to the original browser to finish, or ask your host for a fresh invitation.</p>
         <button type="button" className="btn btn-primary" disabled={checking}
           onClick={()=>void check(false)}>
           {checking?'Checking approval…':'Check approval now'}
         </button>
       </div>}
     {status&&<p role="status" style={{marginTop:14,color:'var(--green)',fontSize:12}}>{status}</p>}
     {error&&<p role="alert" style={{color:'var(--red)',marginTop:14,fontSize:12}}>{error}</p>}
     <div style={{marginTop:14,display:'flex',gap:12,flexWrap:'wrap'}}>
       <a href="/dashboard" style={{fontSize:13,color:'var(--gold)'}}>Already approved? Open PKR →</a>
       <a href="/mobile-login?help=recover" style={{fontSize:13,color:'var(--gold)'}}>Invitation not working? Recovery guide →</a>
     </div>
     <p style={{fontSize:11,color:'var(--muted)',marginTop:22,lineHeight:1.7}}>
       Your invitation expires after 48 hours and is single-use. A forwarded link does not prove phone ownership.
       If access is rejected or expires, ask the host to send a new personal invitation.
     </p>
   </section>
 </main>;
}
