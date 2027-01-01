'use client';
import {Fragment,useEffect,useRef,useState,type ReactNode} from 'react';
import AppDialog from '@/components/AppDialog';
import RoomPlayerProfileEditor from '@/components/RoomPlayerProfileEditor';
import {loadPlayerProfile,loadProfilePayments,paymentTotals,profileTotals} from '@/lib/player-profile';
import type {RoomPlayerProfile,RoomPlayerProfileInput} from '@/lib/api';
import {useRouter} from 'next/navigation';
import {api,clearToken,getToken,fmt,fmtSign,type Event,type User} from '@/lib/api';
import {canUsePush,subscribePush,unsubscribePush,isIOS,isPWAInstalled} from '@/lib/push';
import {useWebDelivery,recordedWebTest,readWebDelivery} from '@/lib/use-web-delivery';
import {permissionLabel,registrationLabel,evidenceLabel,setupHelp} from '@/lib/device-delivery';
import ForegroundSoundToggle from '@/components/ForegroundSoundToggle';
import NotificationStyleTester from '@/components/NotificationStyleTester';
import {usePushTestRetry} from '@/lib/use-push-test-retry';
import NotificationCategorySettings from '@/components/NotificationCategorySettings';
import {NotificationDeliveryPolicyPanel,NotificationDeliveryReportPanel} from '@/lib/notification-delivery-panels';
import RoomExperienceChoice from '@/components/RoomExperienceChoice';
import PersonalHomeViewSettings from '@/components/PersonalHomeViewSettings';
import {PersonalAppearanceSettings} from '@/components/PersonalAppearance';
import {useAppUpdate} from '@/components/AppUpdateContext';
import {collectDisplayDetails} from '@/lib/app-display-details';
import PkrGlyph from '@/components/PkrGlyph';
import {profileHref} from '@/lib/player-profile';
import {billingAccessLabel} from '@/lib/billing-journey';


type Registration={user_id:string;device_count:number};
type SettingsArea='my-profile'|'appearance'|'devices'|'notifications'|'profile'|'privacy'|'club';
const SETTINGS_AREAS=[{id:'my-profile',title:'My profile',icon:'account'},{id:'appearance',title:'Appearance',icon:'sun'},{id:'devices',title:'Security & devices',icon:'shield-check'},{id:'notifications',title:'Notifications',icon:'bell'},{id:'profile',title:'Subscription',icon:'settle'},{id:'privacy',title:'Privacy & support',icon:'lock'},{id:'club',title:'Club settings',icon:'settings'}] as const;
function settingsAreaFromHash(hash:string):SettingsArea{
 const key=hash.replace(/^#/,'');
 if(key==='pkr-account-room-appearance')return 'club';
 if(key==='pkr-account-home-display')return 'appearance';
 if(key==='settings-subscription')return 'profile';
 return SETTINGS_AREAS.find(area=>key==='settings-'+area.id)?.id||'my-profile';
}
function Card({title,caption,children,id}:{title:string;caption?:string;children:ReactNode;id?:string}){
 return <section className="pa-card" id={id}><header className="pa-card-head"><h3>{title}</h3>{caption&&<p>{caption}</p>}</header>{children}</section>
}
function Row({title,caption,children}:{title:string;caption?:string;children:ReactNode}){
 return <div className="pa-row"><div><strong>{title}</strong>{caption&&<small>{caption}</small>}</div>{children}</div>
}
function Heading({title,caption}:{title:string;caption:string}){return <header className="pa-section-head"><h2>{title}</h2><p>{caption}</p></header>}
function Button({children,onClick,disabled=false,kind='secondary'}:{children:ReactNode;onClick:()=>void;disabled?:boolean;kind?:'secondary'|'primary'|'danger'|'quiet'}){
 return <button className={'pa-button pa-'+kind} type="button" disabled={disabled} onClick={onClick}>{children}</button>
}
function Link({href,children,kind='secondary'}:{href:string;children:ReactNode;kind?:'secondary'|'primary'|'danger'|'quiet'}){
 return <a href={href} className={'pa-button pa-'+kind}>{children}</a>
}
type ProfileSummary={games:number|null;net:number|null;toPay:number|null;warning:string};
export default function AccountSettings(){
 const router=useRouter();
 const appUpdate=useAppUpdate();
 const [area,setArea]=useState<SettingsArea>('my-profile');
 const [user,setUser]=useState<User|null>(null);
 const [rooms,setRooms]=useState<Event[]>([]);
 const [selected,setSelected]=useState('');
 const retrySeconds=usePushTestRetry(selected);
 const delivery=useWebDelivery(selected,user?.id,area==='notifications'&&!!user);
 const subscribed=delivery.facts.registered;
 const installed=delivery.checking?null:delivery.facts.installed;
 const [registrations,setRegistrations]=useState<Registration[]|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [signOutOpen,setSignOutOpen]=useState(false),[signOutError,setSignOutError]=useState(''),[signOutBusy,setSignOutBusy]=useState(false);
 const signOutLock=useRef(false);
 function requestSignOut(){if(busy||signOutLock.current)return;setSignOutError('');setSignOutOpen(true)}
 function closeSignOut(){if(!signOutLock.current)setSignOutOpen(false)}
 const [notice,setNotice]=useState('');
 const [pushTestResult,setPushTestResult]=useState('');
 const [displayDetails,setDisplayDetails]=useState('');
 const [displayNotice,setDisplayNotice]=useState('');
 const [hashReady,setHashReady]=useState(false);
 const [player,setPlayer]=useState<{scope:string;profile:RoomPlayerProfile|null}|null>(null),[playerError,setPlayerError]=useState(''),[playerReload,setPlayerReload]=useState(0),[editing,setEditing]=useState(false);
 const [summary,setSummary]=useState<{scope:string;value:ProfileSummary}|null>(null),[summaryError,setSummaryError]=useState('');
 const scope=user&&selected?user.id+':'+selected:'';
 const scopeRef=useRef(scope);scopeRef.current=scope;
 const currentPlayer=player?.scope===scope?player:null;
 const currentSummary=summary?.scope===scope?summary.value:null;
 useEffect(()=>{
  setEditing(false);setPlayer(null);setPlayerError('');
  if(!scope||area!=='my-profile'||!hashReady||!user)return;
  let active=true;
  api.events.profiles(selected).then(r=>{
    if(!active)return;
    const matches=r.profiles.filter(p=>p.profile_key==='member:'+user.id);
    if(matches.length>1)throw Error('Player profile requires review.');
    setPlayer({scope,profile:matches[0]||null});
  }).catch(e=>{if(active)setPlayerError(e instanceof Error?e.message:'Player details unavailable.')});
  return()=>{active=false};
 },[scope,area,hashReady,playerReload]);
 useEffect(()=>{
  setSummary(null);setSummaryError('');
  if(!scope||area!=='my-profile'||!hashReady||!user)return;
  const controller=new AbortController(),signal=controller.signal;
  void (async()=>{
   try{
    const p=await loadPlayerProfile(selected,user.id,signal);
    if(signal.aborted||p.viewerId!==user.id||p.playerId!==user.id||p.roomId!==selected)return;
    const totals=profileTotals(p.rows,p.complete);
    let toPay:number|null=null;let warning=p.warning;
    try{const payments=await loadProfilePayments(p,signal);toPay=paymentTotals(payments,user.id).toPay;warning=[warning,payments.warning].filter(Boolean).join(' ')}catch{warning=[warning,'Settlement totals could not be verified.'].filter(Boolean).join(' ')}
    if(!signal.aborted)setSummary({scope,value:{games:p.complete?p.rows.length:null,net:totals.net,toPay,warning}});
   }catch(e){if(!signal.aborted)setSummaryError(e instanceof Error?e.message:'Saved records unavailable.')}
  })();
  return()=>controller.abort();
 },[scope,area,hashReady,playerReload]);
 async function saveMyProfile(input:RoomPlayerProfileInput){
  if(!user||!currentPlayer||scopeRef.current!==scope||input.profile_key!=='member:'+user.id)throw Error('Account or club changed. Reopen your profile.');
  const payload={...input,private_notes:currentPlayer.profile?.private_notes??null,expected_updated_at:currentPlayer.profile?.updated_at??0};
  const result=await api.events.saveProfile(selected,payload);
  if(!result.ok||result.profile.profile_key!==input.profile_key)throw Error('Profile save could not be verified.');
  const fresh=await api.events.profiles(selected);
  const matches=fresh.profiles.filter(p=>p.profile_key===input.profile_key),saved=matches[0];
  const fields=['profile_key','screen_name','avatar_data','avatar_emoji','phone','preferred_contact','private_notes'] as const;
  if(matches.length!==1||!saved||fields.some(k=>saved[k]!==result.profile[k])||scopeRef.current!==scope)throw Error('Reload your selected club to check the saved profile.');
  setPlayer({scope,profile:saved});setNotice('Club player details saved.');
 }

 useEffect(()=>{
  let alive=true;
  if(!getToken()){router.replace('/');return}
  Promise.all([api.auth.me(),api.events.list()]).then(([person,list])=>{
   if(!alive)return;
   setUser(person);setRooms(list);
   let preferred='';try{preferred=new URL(window.location.href).searchParams.get('room')||localStorage.getItem('pkr_preferred_room')||'';}catch{}
   setSelected(list.find(x=>x.id===preferred)?.id||list.find(x=>x.status!=='ended')?.id||list[0]?.id||'');
  }).catch(()=>{if(alive)setNotice('Unable to load account details. Please check your connection.')})
   .finally(()=>{if(alive)setLoading(false)});
  return()=>{alive=false};
 },[router]);
 useEffect(()=>{
  setRegistrations(null);
  if(!selected||!hashReady)return;
  let live=true;
  if(area==='club'&&['host','cohost'].includes(rooms.find(x=>x.id===selected)?.role||'')){
   api.events.pushRegistrations(selected).then(x=>{if(live)setRegistrations(x.members)}).catch(()=>{});
  }
  return()=>{live=false};
 },[selected,rooms,area,hashReady]);
 // Preserve existing room/home appearance links, plus back/forward navigation.
 useEffect(()=>{
  const sync=()=>{setArea(settingsAreaFromHash(window.location.hash));setHashReady(true);setNotice('');};
  sync();window.addEventListener('hashchange',sync);window.addEventListener('popstate',sync);
  return()=>{window.removeEventListener('hashchange',sync);window.removeEventListener('popstate',sync)};
 },[]);
 useEffect(()=>{
  if(loading||!hashReady)return;
  const target=window.location.hash.slice(1);
  if(target==='pkr-account-room-appearance'||target==='pkr-account-home-display'){
   document.getElementById(target)?.scrollIntoView({block:'start',behavior:'instant'});
  }
 },[loading,area,hashReady]);
 function chooseArea(next:SettingsArea){
  if(next===area)return;
  setArea(next);setNotice('');setEditing(false);
  const url=new URL(window.location.href);url.hash='settings-'+next;
  window.history.pushState(window.history.state,'',url.pathname+url.search+url.hash);
 }
 const room=rooms.find(x=>x.id===selected);
 const canManage=room?.role==='host'||room?.role==='cohost';
 const registeredDevices=registrations?.filter(r=>r.device_count>0).length||0;
 async function enable(){
  if(!selected||busy)return;
  setBusy(true);setNotice('');
  try{
   if(!canUsePush()){setNotice('Push notifications are unavailable in this browser. Use the installation guide for your device.');return}
   if(!('Notification' in window)){setNotice('Notifications are not supported here.');return}
   if(isIOS()&&!isPWAInstalled()){setNotice('Open PKR from its Home Screen icon before enabling alerts.');return}
   if(Notification.permission==='denied'){setNotice('Notifications are blocked. Change your phone or browser settings, then recheck.');return}
   const p=Notification.permission==='granted'?'granted':await Notification.requestPermission();
   if(p!=='granted'){setNotice('Notifications are blocked. Check your phone or browser settings.');return}
   const ok=await subscribePush(selected,user?.id,user?.name);
   const verified=ok&&(await readWebDelivery(selected,user?.id)).registered===true;
   setNotice(verified?'Notifications are registered for this device and poker club.':
     'PKR could not verify your registration. Please try again.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not enable notifications.')}
  finally{setBusy(false);void delivery.recheck()}
 }
 async function disable(){
  if(!selected||busy)return;setBusy(true);
  try{
   const ok=await unsubscribePush(selected);
   if(ok){setNotice('Notifications disabled for this club on this device. Recheck server registration below.')}
   else setNotice('Unable to disable notifications. Check the current subscription.');
  }catch{setNotice('Unable to change notifications.')}
  finally{setBusy(false);void delivery.recheck()}
 }
 async function test(){
  if(!selected||busy||retrySeconds>0)return;setBusy(true);setPushTestResult('Requesting a real push test…');
  try{
   const ok=(await recordedWebTest(selected,user?.id)).accepted===true;
   setPushTestResult(ok?'The push service accepted the test request. Check your phone notification centre; delivery is not guaranteed.':
     'The push service did not accept the test. Check this device’s notification settings and PKR registration.');
  }catch{setPushTestResult('Unable to send a real push notification. Please check your connection and try again.')}
  finally{setBusy(false);void delivery.recheck()}
 }
 async function managePlan(){
  if(busy)return;setBusy(true);
  try{const r=await api.billing.portal();if(r.url)window.location.assign(r.url)}
  catch{setNotice('The billing portal could not be opened. Please try again.')}
  finally{setBusy(false)}
 }
 async function signOut(localOnly=false){
  if(signOutLock.current)return;
  signOutLock.current=true;setSignOutBusy(true);setSignOutError('');
  try{
   if(!localOnly)await api.auth.logout();
   clearToken();
   window.location.replace('/');
  }catch{
   setSignOutError('The server sign-out could not be confirmed. Retry, or sign out on this device only. Other sessions may remain active.');
   signOutLock.current=false;setSignOutBusy(false);
  }
 }
 async function copyDisplayDetails(){
  const details=JSON.stringify(collectDisplayDetails(),null,2);
  try{
   if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');
   await navigator.clipboard.writeText(details);setDisplayDetails('');
   setDisplayNotice('Display details copied. They contain only the app version and screen layout information.');
  }catch{
   setDisplayDetails(details);setDisplayNotice('Select and copy the display details below.');
  }
 }

 if(loading||!hashReady)return <main className="pkr-primary-page pkr-account-page"><p role="status">Loading account settings…</p></main>;
 const role=room?.role==='host'?'Host':room?.role==='cohost'?'Co-host':room?'Player':'Member';
 const memberName=user?.name||'PKR member',initials=memberName.trim().split(/\s+/).slice(0,2).map(n=>n[0]?.toUpperCase()).join('');
 const profile=currentPlayer?.profile,profileUrl=user&&selected?profileHref(selected,user.id,'results').replace('from=results','from=account'):'';
 // Keep the old billing hash (#settings-profile) while new personal profile has its own canonical route.
 const selectClub=()=> <label className="pa-scope"><span>Selected poker club</span><select aria-label="Settings poker club" disabled={!rooms.length||busy} value={selected} onChange={e=>{
  const id=e.target.value;setSelected(id);setNotice('');setPushTestResult('');setEditing(false);
  try{localStorage.setItem('pkr_preferred_room',id)}catch{}window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:id}));
 }} >{!rooms.length&&<option value="">No club connected</option>}{rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>;
 const avatar=(large=false)=> <span className={'pa-avatar'+(large?' large':'')} aria-hidden="true"><span>{initials||'PKR'}</span>{user?.avatar_url&&<img src={user.avatar_url} alt="" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>}</span>;
 const pokerRecord=(view?:'settlements')=>{if(profileUrl)router.push(profileHref(selected,user!.id,'results').replace('from=results','from=account')+(view?'&view='+view:''))};
 const contactLabel=profile?.preferred_contact==='whatsapp'?'WhatsApp':profile?.preferred_contact==='sms'?'SMS':profile?.preferred_contact==='email'?'Email':'None selected';
 return <main className="pkr-primary-page pkr-account-page pkr-organised-account v5-account-page v5-owned-account-frame" data-pkr-v5-owned="account-frame">
 <div className="v5-owned-account pa-account" data-pkr-v5-owned="account" data-testid="account-redesign">
  <header className="page-head pa-head"><div><div className="eyebrow">YOUR PKR ACCOUNT</div><h1>Account &amp; settings</h1><p>Your personal account, this device’s preferences and the selected club’s settings.</p></div><span className="pa-scope-tag">Private account</span></header>
  <div className="pa-workspace">
   <aside className="pa-index">
    <div className="pa-index-identity">{avatar()}<div><strong>{memberName}</strong><small>{user?'Signed in':'Account unavailable'}</small></div></div>
    <nav className="pa-nav" aria-label="Account sections">{SETTINGS_AREAS.map(item=><Fragment key={item.id}>{item.id==='my-profile'&&<span className="pa-nav-label">Personal</span>}{item.id==='club'&&<span className="pa-nav-label">{canManage?'Club administration':'Club'}</span>}<button data-group={item.id==='club'?'club':'personal'} type="button" aria-current={area===item.id?'page':undefined} aria-controls={'settings-panel-'+item.id} onClick={()=>chooseArea(item.id)}><PkrGlyph name={item.icon} size={18}/><span>{item.id==='club'&&!canManage?'My club':item.title}</span><PkrGlyph name="chevron-right" size={14} className="pa-nav-chevron"/></button></Fragment>)}</nav>
    {user&&area!=='devices'&&<button type="button" className="pa-button pa-danger pa-index-signout" disabled={busy||signOutBusy} onClick={requestSignOut}>Sign out</button>}
    <div className="pa-index-help"><PkrGlyph name="help" size={18}/><div><strong>Need help?</strong><p>Account recovery and support.</p><a href="/support">Open support</a></div></div>
   </aside>
   <div className="pkr-settings-content pa-content" data-active-area={area}>
    {notice&&<p role="status" className="pkr-account-notice">{notice}</p>}
    {!user?<div className="pa-card"><div className="pa-body"><h2>Account unavailable</h2><p>Your account could not be verified. No settings have been changed.</p><Link href="/mobile-login">Restore access</Link><Button onClick={()=>window.location.reload()}>Retry</Button></div></div>:<>
    {area==='my-profile'&&<section id="settings-panel-my-profile" className="pa-section" aria-label="My profile">
      <Heading title="My profile" caption="Your account identity and your player information."/>
      <section className="pa-card"><div className="pa-body pa-profile-hero">{avatar(true)}<div><div className="eyebrow">PERSONAL ACCOUNT</div><h2>{memberName}</h2><p>{user.email||'Approved account'} · <span className="pa-status">Signed in</span></p></div><Button kind="primary" disabled={!selected||!currentPlayer} onClick={()=>setEditing(true)}>Edit player details</Button></div><Row title="Sign-in identity" caption="Your original linked account is kept unchanged."><span className="pa-value">{user.email?'Linked email':'Approved account'}</span></Row></section>
      <Card title="My player information" caption="Club-specific display details and access.">
       <div className="pa-body">{selectClub()}<Button kind="quiet" onClick={()=>router.push('/dashboard?home=full#pkr-rooms')}>View poker clubs</Button></div>
       {selected?<><Row title="Screen name" caption="Name displayed to this club"><span className="pa-value pa-club-identity">{currentPlayer&&(profile?.avatar_data||profile?.avatar_emoji)&&<span className="pa-avatar" aria-hidden="true">{profile.avatar_emoji||initials}{profile.avatar_data&&<img src={profile.avatar_data} alt="" onError={e=>{e.currentTarget.hidden=true}}/>}</span>}{currentPlayer?profile?.screen_name||memberName:'—'}</span></Row><Row title="Club membership" caption={room?.name}><span className="pa-value">{role}</span></Row><Row title="Contact preference" caption="Visible only to authorised people"><span className="pa-value">{currentPlayer?contactLabel:'—'}</span></Row><div className="pa-body pa-profile-edit">{playerError?<><p role="alert">{playerError}</p><Button onClick={()=>setPlayerReload(v=>v+1)}>Retry player details</Button></>:<Button disabled={!currentPlayer} onClick={()=>setEditing(true)}>Edit club player details</Button>}</div></>:<div className="pa-body"><p>Join a private club to create your club player profile.</p><Link href="/dashboard">My poker clubs</Link></div>}
      </Card>
      <Card title="My invitations" caption="Access private game invitations and guest games."><div className="pa-body"><Link href="/dashboard#my-invitations">View my invitations</Link></div></Card>
      <Card title="My poker records" caption="Open your verified game results and settlements."><div className="pa-body"><div className="pa-metrics">{[{label:'Games played',value:currentSummary?.games??'—'},{label:'Recorded net',value:currentSummary?.net!=null?fmtSign(currentSummary.net):'—',tone:currentSummary?.net},{label:'To pay',value:currentSummary?.toPay!=null?fmt(currentSummary.toPay):'—'}].map(m=><div key={m.label}><small>{m.label}</small><strong data-tone={m.tone==null?'neutral':m.tone>0?'gain':m.tone<0?'loss':'neutral'}>{m.value}</strong></div>)}</div>
       {summaryError&&<p role="alert">{summaryError}</p>}{currentSummary?.warning&&<p role="status">{currentSummary.warning}</p>}{selected&&!currentSummary&&!summaryError&&<p>Checking linked saved records…</p>}
       <div className="pa-actions"><Button kind="primary" disabled={!selected} onClick={()=>pokerRecord()}>View my poker record</Button><Button disabled={!selected} onClick={()=>pokerRecord('settlements')}>My settlements</Button></div><p>Poker results and payment status are separate records. Unverified totals are not displayed.</p></div></Card>
    </section>}
    {area==='appearance'&&<section id="settings-panel-appearance" className="pa-section" aria-label="Appearance and personal preferences">
      <Heading title="Appearance" caption="Changes apply only to this device, not other devices or club members."/>
      <Card title="Colour mode" caption="Same Power Play identity, whichever mode you use."><div className="pa-body"><PersonalAppearanceSettings/></div></Card>
      <Card title="Home experience" caption="Choose what opens when you tap Home." id="pkr-account-home-display"><div className="pa-body" data-testid={canManage?'host-home-settings':'player-home-settings'}><PersonalHomeViewSettings/>{canManage&&<Button kind="quiet" onClick={()=>router.push('/dashboard?view=player&room='+encodeURIComponent(selected))}>Preview the player experience</Button>}</div></Card>
      <Card title="Club-wide layout" caption="The shared dashboard is managed separately."><Row title="Club appearance" caption={room?.role==='host'?'Change the shared layout in Club settings.':'Your host manages the shared club layout.'}><Button onClick={()=>chooseArea('club')}>Open club settings</Button></Row></Card>
    </section>}
    {area==='devices'&&<section id="settings-panel-devices" className="pa-section" aria-label="Security and devices">
      <Heading title="Security & devices" caption="Manage the identity you use to sign in and access PKR."/>
      <Card title="Sign-in & recovery" caption="Keep your original identity to preserve linked poker history."><Row title="Sign-in identity" caption={user.email||'Approved account without a saved email'}><span className="pa-status">Signed in</span></Row><Row title="Recover your account" caption="Restore access without creating a duplicate identity."><Link href="/support">Recovery guide</Link></Row>{!user.email&&<Row title="Link Google" caption="Eligible approved accounts can link through the native app."><Link href="/support">Account linking help</Link></Row>}</Card>
      <Card title="This device"><Row title="Current session" caption={installed===null?'Checking this device':installed?'PKR installed on this device':'Browser session'}><span className="pa-status">Active</span></Row><Row title="Installation" caption="Install or reconnect PKR."><Link href={'/install'+(selected?'?group='+encodeURIComponent(selected):'')}>Installation guide</Link></Row><Row title="Biometric unlock" caption="Requires native security and secure credentials."><span className="pa-value">Not enabled on web</span></Row></Card>
      <details className="pa-card pa-details"><summary>App updates &amp; troubleshooting</summary><div className="pa-body" data-testid="app-version-settings"><p>Running version <code data-testid="running-app-version" data-version={appUpdate.runningVersion} title={appUpdate.runningVersion}>{appUpdate.runningVersion.slice(0,12)}</code></p><p role="status">{appUpdate.status==='checking'?'Checking for an app update…':appUpdate.status==='available'?'An app update is ready.':appUpdate.status==='current'?'You are using the latest app version.':appUpdate.error||'Check whether a newer PKR version is available.'}</p><div className="pa-actions"><Button disabled={appUpdate.status==='checking'} onClick={()=>void appUpdate.checkForUpdates()}>Check for updates</Button><Button onClick={appUpdate.refresh}>Refresh app</Button><Button onClick={()=>void copyDisplayDetails()}>Copy display details</Button></div><p>Refreshing keeps your saved games and device sign-in. Save unfinished entries first. For cached home-screen icons, see the <a href="/install">installation guide</a> before removing a shortcut.</p>{appUpdate.notice&&<p role="status">{appUpdate.notice}</p>}{displayNotice&&<p role="status">{displayNotice}</p>}{displayDetails&&<label className="pkr-account-label">Display details<textarea readOnly value={displayDetails} rows={10} onFocus={e=>e.currentTarget.select()}/></label>}</div></details>
      <Card title="Session"><Row title="Sign out" caption="Save and synchronise pending game changes first."><Button kind="danger" disabled={busy||signOutBusy} onClick={requestSignOut}>Sign out</Button></Row></Card>
    </section>}
    {area==='notifications'&&<section id="settings-panel-notifications" className="pa-section" aria-label="Notifications">
      <Heading title="Notification preferences" caption="Control your own alerts without mixing them with host reporting."/>
      <Card title="Notification inbox"><Row title="Club alerts" caption="View saved game, result and payment updates."><Button onClick={()=>router.push('/account/notifications')}>Open notifications <PkrGlyph name="chevron-right" size={16}/></Button></Row></Card>
      <Card title="Device & club alerts" caption="Choose which notifications are delivered to this device."><div className="pa-body">{selectClub()}</div>{selected?<><Row title="Push notifications" caption={'Permission: '+permissionLabel(delivery.facts.permission)+' · '+(delivery.checking?'Checking…':registrationLabel(subscribed))}><Button kind={subscribed?'secondary':'primary'} disabled={busy||delivery.checking||subscribed===null||delivery.facts.permission==='denied'||delivery.facts.permission==='unsupported'} onClick={()=>void(subscribed?disable():enable())}>{subscribed?'Disable for this club':'Enable notifications'}</Button></Row><Row title="Last delivery test" caption={evidenceLabel(delivery.facts.evidence)}>{delivery.facts.evidence?.outcome==='accepted'&&!delivery.facts.evidence.receivedAt&&<Button disabled={busy||delivery.checking||subscribed!==true} onClick={()=>void delivery.confirm().then(()=>setNotice('Receipt confirmed on this device.')).catch(e=>setNotice(e instanceof Error?e.message:'Receipt could not be saved.'))}>I received the test</Button>}</Row><Row title="Check device status" caption={setupHelp(delivery.facts.platform,delivery.facts.installed,delivery.facts.permission)}><Button disabled={busy||delivery.checking} onClick={()=>void delivery.recheck()}>Recheck</Button></Row><Row title="Phone setup" caption="Device sound, Focus and delivery are controlled by your operating system."><Link href={'/install?group='+encodeURIComponent(selected)}>Setup guide</Link></Row></>:<div className="pa-body"><p>No club connected.</p></div>}</Card>
      {selected&&user&&<Card title="Alert delivery policy"><div className="pa-body"><NotificationDeliveryPolicyPanel key={scope} roomId={selected} memberId={user.id} canManage={canManage}/></div></Card>}
      {selected&&user&&room?.role==='host'&&<Card title="Host notification reporting"><div className="pa-body"><NotificationDeliveryReportPanel key={scope} roomId={selected} memberId={user.id} host/></div></Card>}
      {selected&&<Card title="Alert categories & quiet hours" caption="Updates remain available in your PKR inbox."><div className="pa-body"><NotificationCategorySettings key={scope} eventId={selected} canManage={canManage}/></div></Card>}
      <Card title="Sounds & accessibility"><div className="pa-body"><ForegroundSoundToggle/><p>In-app sounds work while PKR is open. Background alerts follow your phone's settings; PKR cannot override Silent mode.</p></div></Card>
      <details className="pa-card pa-details pkr-settings-advanced"><summary>Advanced notification appearance &amp; test delivery</summary><div className="pa-body"><NotificationStyleTester canSendReal={Boolean(selected&&subscribed)} realBusy={busy} retrySeconds={retrySeconds} realStatus={pushTestResult} onSendReal={test}/></div></details>
    </section>}
    {area==='profile'&&<section id="settings-panel-profile" className="pa-section" aria-label="Subscription">
      <Heading title="Subscription & entitlement" caption="Check your saved host access. Use the original billing provider for invoices or cancellation; player access is separate."/>
      <Card title="Current access" caption="Recorded entitlement for this account."><div className="pa-body"><span className="eyebrow">YOUR SAVED PLAN</span><h2>{billingAccessLabel(user)}</h2><p>{user.plan==='lifetime'?'Lifetime plan recorded. Existing lifetime access remains unchanged.':'This is the saved account entitlement, not a new purchase or payment confirmation.'}</p>{(user.billing_portal_available||user.has_payment)&&<Button kind="primary" disabled={busy} onClick={()=>void managePlan()}>Manage existing subscription</Button>}</div></Card>
      <Card title="Billing & entitlement"><Row title="Billing, invoices & cancellation" caption={user.billing_portal_available||user.has_payment?'Open the original billing provider.':'No billing portal available for this account.'}>{(user.billing_portal_available||user.has_payment)?<Button disabled={busy} onClick={()=>void managePlan()}>Billing, invoices &amp; cancellation</Button>:<Link href="/support">Billing help</Link>}</Row><Row title="Restore existing access" caption="Do not start another subscription to recover a saved entitlement."><Link href="/support">Subscription help</Link></Row></Card>
    </section>}
    {area==='privacy'&&<section id="settings-panel-privacy" className="pa-section" aria-label="Privacy and support">
      <Heading title="Privacy & support" caption="Your data, legal information and help in one place."/>
      <Card title="Your information"><Row title="My records" caption="Review verified saved results and financial history."><Button disabled={!selected} onClick={()=>pokerRecord()}>View my records</Button></Row><Row title="Privacy enquiries" caption="Contact PKR about your personal information."><Link href="mailto:support@mypkr.app">Contact support</Link></Row></Card>
      <Card title="Help & legal"><Row title="Help & support" caption="Account access, installation and troubleshooting."><Link href="/support">Open help</Link></Row>{[['Privacy Policy','/privacy'],['Terms of Service','/terms'],['Responsible use','/responsible-use']].map(([title,href])=><Row key={href} title={title}><Link href={href}>View</Link></Row>)}</Card>
      <Card title="Account deletion" caption="Deleting your account is not the same as cancelling billing. Shared game records have separate retention requirements."><Row title="Manage deletion request" caption="Review the existing verified deletion process."><Link kind="danger" href="/account/deletion">Manage account deletion</Link></Row></Card>
    </section>}
    {area==='club'&&<section id="settings-panel-club" className="pa-section" aria-label="Club settings">
      <Heading title={canManage?'Club settings':'My club'} caption="Club-scoped information, separate from your personal account."/>
      <Card title="Club access"><div className="pa-body">{selectClub()}</div><Row title="Membership" caption={room?.name||'No connected club'}><span className="pa-value">{role}</span></Row><Row title="Club directory" caption="Review authorised members."><Button onClick={()=>router.push(selected?'/events/'+encodeURIComponent(selected)+'?tab=members':'/dashboard?home=full#pkr-rooms')}>{selected?'Players':'My poker clubs'}</Button></Row></Card>
      <Card title="Shared dashboard layout" caption={room?.role==='host'?'Host-only setting · changes Home priorities for this selected club, not the live table or personal device settings.':'Only your host can change this setting.'} id="pkr-account-room-appearance"><div className="pa-body">{selected?<RoomExperienceChoice key={(user?.id||'')+':'+selected} roomId={selected} roomName={room?.name} canChange={room?.role==='host'}/>:<p>Join a club to see its chosen layout.</p>}</div></Card>
      {canManage&&<Card title="Host administration" caption="Operational reporting belongs in the club workspace."><Row title="Member notification setup" caption={registrations?registeredDevices+' of '+registrations.length+' members have a registered device. Registration does not guarantee delivery.':'Device registration data is unavailable.'}><Button onClick={()=>router.push('/events/'+encodeURIComponent(selected)+'?tab=members&view=roster')}>View registrations</Button></Row>{room?.role==='host'&&<Row title="Invitations & approvals" caption="Manage access to the club and games."><Button onClick={()=>router.push('/events/'+encodeURIComponent(selected)+'?tab=members&view=invite')}>Open player management</Button></Row>}</Card>}
    </section>}
    </>}
   </div>
  </div>
  {signOutOpen&&user&&<AppDialog viewportSafe className="pa-signout-dialog" aria-labelledby="pkr-signout-title" onDismiss={closeSignOut}><div className="pa-signout-sheet" aria-busy={signOutBusy}><h2 id="pkr-signout-title">Sign out of PKR?</h2><p>Check that any pending game changes have been saved and synchronised. Sign in again with your original account to keep your membership and records.</p>{signOutError&&<p role="alert">{signOutError}</p>}{signOutBusy&&<p role="status">Signing out…</p>}<div className="pa-actions"><button type="button" className="btn" disabled={signOutBusy} onClick={closeSignOut}>Cancel</button><button type="button" className="btn" disabled={signOutBusy} onClick={()=>void signOut()}>Sign out</button>{signOutError&&<button type="button" className="btn" disabled={signOutBusy} onClick={()=>void signOut(true)}>Sign out on this device only</button>}</div></div></AppDialog>}
  {editing&&currentPlayer&&user&&<AppDialog viewportSafe className="pkr-player-profile-overlay" onDismiss={()=>setEditing(false)} aria-label="Edit my club player details"><div className="pkr-player-profile-sheet"><RoomPlayerProfileEditor key={scope} profileKey={'member:'+user.id} canonicalName={memberName} avatarFallback={user.avatar_url} initial={profile||null} canEdit canManage={false} onClose={()=>setEditing(false)} onSave={saveMyProfile}/></div></AppDialog>}
 </div></main>;
}
