'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,clearToken,getToken,type Event,type User} from '@/lib/api';
import {canUsePush,ensurePushForRoom,isPWAInstalled,subscribePush,unsubscribePush,sendRealTestNotification} from '@/lib/push';
import ForegroundSoundToggle from '@/components/ForegroundSoundToggle';
import NotificationStyleTester from '@/components/NotificationStyleTester';
import NotificationCategorySettings from '@/components/NotificationCategorySettings';
import RoomExperienceChoice from '@/components/RoomExperienceChoice';
import PersonalHomeViewSettings from '@/components/PersonalHomeViewSettings';
import {PersonalAppearanceSettings} from '@/components/PersonalAppearance';
import {useAppUpdate} from '@/components/AppUpdateContext';
import {collectDisplayDetails} from '@/lib/app-display-details';
import PkrGlyph from '@/components/PkrGlyph';
import {profileHref} from '@/lib/player-profile';
import {billingAccessLabel} from '@/lib/billing-journey';


type Registration={user_id:string;device_count:number};
type SettingsArea='appearance'|'devices'|'notifications'|'profile'|'privacy';
const SETTINGS_AREAS:{id:SettingsArea;title:string}[]=[
 {id:'appearance',title:'Preferences'},
 {id:'devices',title:'Security & devices'},
 {id:'notifications',title:'Notifications'},
 {id:'profile',title:'Subscription'},
 {id:'privacy',title:'Privacy'},
];
function settingsAreaFromHash(hash:string):SettingsArea{
 const key=hash.replace(/^#/,'');
 if(key==='pkr-account-room-appearance'||key==='pkr-account-home-display')return 'appearance';
 return SETTINGS_AREAS.find(area=>key==='settings-'+area.id)?.id||'appearance';
}
export default function AccountSettings(){
 const router=useRouter();
 const appUpdate=useAppUpdate();
 const [area,setArea]=useState<SettingsArea>('appearance');
 const [user,setUser]=useState<User|null>(null);
 const [rooms,setRooms]=useState<Event[]>([]);
 const [selected,setSelected]=useState('');
 const [subscribed,setSubscribed]=useState<boolean|null>(null);
 const [registrations,setRegistrations]=useState<Registration[]|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [pushTestResult,setPushTestResult]=useState('');
 const [installed,setInstalled]=useState<boolean|null>(null);
 const [permission,setPermission]=useState('unknown');
 const [displayDetails,setDisplayDetails]=useState('');
 const [displayNotice,setDisplayNotice]=useState('');
 useEffect(()=>{
  let alive=true;
  if(!getToken()){router.replace('/');return}
  Promise.all([api.auth.me(),api.events.list()]).then(([person,list])=>{
   if(!alive)return;
   setUser(person);setRooms(list);
   let preferred='';try{preferred=localStorage.getItem('pkr_preferred_room')||'';}catch{}
   setSelected(list.find(x=>x.id===preferred)?.id||list.find(x=>x.status!=='ended')?.id||list[0]?.id||'');
  }).catch(()=>{if(alive)setNotice('Unable to load account details. Please check your connection.')})
   .finally(()=>{if(alive)setLoading(false)});
  setInstalled(isPWAInstalled());
  setPermission('Notification' in window?Notification.permission:'unsupported');
  return()=>{alive=false};
 },[router]);
 useEffect(()=>{
  if(!selected)return;
  let live=true;
  setSubscribed(null);setRegistrations(null);
  void ensurePushForRoom(selected).then(value=>{if(live)setSubscribed(value)}).catch(()=>{if(live)setSubscribed(false)});
  if(rooms.find(x=>x.id===selected)?.role!=='member'){
   api.events.pushRegistrations(selected).then(x=>{if(live)setRegistrations(x.members)}).catch(()=>{});
  }
  return()=>{live=false};
 },[selected,rooms]);
 // Preserve existing room/home appearance links, plus back/forward navigation.
 useEffect(()=>{
  const sync=()=>setArea(settingsAreaFromHash(window.location.hash));
  sync();window.addEventListener('hashchange',sync);window.addEventListener('popstate',sync);
  return()=>{window.removeEventListener('hashchange',sync);window.removeEventListener('popstate',sync)};
 },[]);
 useEffect(()=>{
  if(loading||area!=='appearance')return;
  const target=window.location.hash.slice(1);
  if(target==='pkr-account-room-appearance'||target==='pkr-account-home-display'){
   document.getElementById(target)?.scrollIntoView({block:'start',behavior:'instant'});
  }
 },[loading,area]);
 function chooseArea(next:SettingsArea){
  if(next===area)return;
  setArea(next);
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
   const p=Notification.permission==='granted'?'granted':await Notification.requestPermission();
   setPermission(p);
   if(p!=='granted'){setNotice('Notifications are blocked. Check your phone or browser settings.');return}
   const ok=await subscribePush(selected,user?.id,user?.name);
   const verified=ok&&await ensurePushForRoom(selected);
   setSubscribed(verified);
   setNotice(verified?'Notifications are registered for this device and poker club.':
     'PKR could not verify your registration. Please try again.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not enable notifications.')}
  finally{setBusy(false)}
 }
 async function disable(){
  if(!selected||busy)return;setBusy(true);
  try{
   const ok=await unsubscribePush(selected);
   if(ok){setSubscribed(false);setNotice('Notifications disabled for this club on this device.')}
   else setNotice('Unable to disable notifications. Check the current subscription.');
  }catch{setNotice('Unable to change notifications.')}
  finally{setBusy(false)}
 }
 async function test(){
  if(!selected||busy)return;setBusy(true);setPushTestResult('Requesting a real push test…');
  try{
   const ok=await sendRealTestNotification(selected);
   setPushTestResult(ok?'The push service accepted the test request. Check your phone notification centre; delivery is not guaranteed.':
     'The push service did not accept the test. Check this device’s notification settings and PKR registration.');
  }catch{setPushTestResult('Unable to send a real push notification. Please check your connection and try again.')}
  finally{setBusy(false)}
 }
 async function managePlan(){
  if(busy)return;setBusy(true);
  try{const r=await api.billing.portal();if(r.url)window.location.assign(r.url)}
  catch{setNotice('The billing portal could not be opened. Please try again.')}
  finally{setBusy(false)}
 }
 async function signOut(){clearToken();try{await api.auth.logout()}catch{}router.replace('/')}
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
 if(loading)return <main className="pkr-primary-page pkr-account-page"><p role="status">Loading account settings…</p></main>;
 const role=room?.role==='host'?'Host':room?.role==='cohost'?'Co-host':room?'Player':'Member';
 const memberName=user?.name||'PKR member';
 const initials=memberName.trim().split(/\s+/).slice(0,2).map(n=>n[0]?.toUpperCase()).join('');
 return <main className="pkr-primary-page pkr-account-page pkr-organised-account v5-account-page v5-owned-account-frame" data-pkr-v5-owned="account-frame">
 <div className="v5-owned-account" data-pkr-v5-owned="account">
  <header className="page-head"><div><div className="eyebrow">{room?.name||'Your PKR account'}</div><h1>Account</h1><p>Profile, access, security and preferences.</p></div></header>
  <section className="profile-banner" aria-label="Your verified account">
   <div className="profile-head">
    <span className="account-avatar" aria-hidden="true"><span>{initials}</span>{user?.avatar_url&&<img src={user.avatar_url} alt="" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.hidden=true}}/>}</span>
    <div><h2>{memberName}</h2><p>{room?role+' · '+room.name:user?.email||'No club connected'}</p></div>
   </div><span className="status">{user?'Signed in':'Account unavailable'}</span>
  </section>
  <nav className="account-tabs" aria-label="Account sections">
   {SETTINGS_AREAS.map(item=><button key={item.id} type="button" aria-current={area===item.id?'page':undefined} aria-controls={'settings-panel-'+item.id} onClick={()=>chooseArea(item.id)}>{item.title}</button>)}
  </nav>
  <label className="account-club-choice">Poker club
   <select aria-label="Settings poker club" disabled={!rooms.length} value={selected} onChange={e=>{
     const id=e.target.value;setSelected(id);setNotice('');setPushTestResult('');setRegistrations(null);
     try{localStorage.setItem('pkr_preferred_room',id)}catch{}
     window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:id}));
   }}>
    {!rooms.length&&<option value="">No club connected</option>}
    {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
   </select>
  </label>
  <div className="pkr-account-layout pkr-settings-content" data-active-area={area}>
   {notice&&<p role="status" className="pkr-account-notice">{notice}</p>}
   <section id="settings-panel-appearance" className="pkr-settings-area" hidden={area!=='appearance'} aria-label="Appearance and club preferences">
    <header className="pkr-settings-area-heading"><h2>Personal preferences</h2><p>Shared appearance and role-based access</p></header>
   <PersonalAppearanceSettings/>
   {selected&&<section id="pkr-account-home-display" className="pkr-primary-panel pkr-account-appearance" data-testid={canManage?'host-home-settings':'player-home-settings'}>
    <h2>Home layout</h2>
    <PersonalHomeViewSettings/>
    {canManage&&<div className="pkr-account-actions pkr-account-preview-action">
     <button type="button" className="pkr-primary-outline" onClick={()=>router.push('/dashboard?view=player&room='+encodeURIComponent(selected))}>Preview the player experience</button>
    </div>}
   </section>}
   <section id="pkr-account-room-appearance" className="pkr-primary-panel pkr-account-appearance">
    <h2>Club dashboard layout</h2>
    {selected?<RoomExperienceChoice roomId={selected} canChange={room?.role==='host'}/>:
      <p>Join a poker club to see its selected experience.</p>}
   </section>
    <div className="settings-row"><div><strong>My player information</strong><small>Performance and financial history in the selected club</small></div><button type="button" className="pkr-primary-outline" disabled={!user||!selected} onClick={()=>{if(user&&selected)router.push(profileHref(selected,user.id,'players'))}}><PkrGlyph name="users" size={17}/> Profile</button></div>
    <div className="settings-row"><div><strong>Private club</strong><small>{selected?role+' access · '+room?.name:'No connected club'}</small></div><button type="button" className="pkr-primary-outline" onClick={()=>router.push(selected?'/events/'+encodeURIComponent(selected)+'?tab=members':'/dashboard?home=full#pkr-rooms')}><PkrGlyph name="settings" size={17}/> {selected?'Club management':'My poker clubs'}</button></div>
   </section>
   <section id="settings-panel-devices" className="pkr-settings-area" hidden={area!=='devices'} aria-label="Security and devices">
    <header className="pkr-settings-area-heading"><h2>Security</h2><p>Account access and device management</p></header>
    <div className="settings-row"><div><strong>Sign-in identity</strong><small>{user?.email||'Account email unavailable'}</small></div><span className="status">{user?'Account loaded':'Not verified'}</span></div>
    <div className="settings-row"><div><strong>Device access</strong><small>{installed===null?'Checking this device':installed?'PKR installed on this device':'Browser session'} · Device recovery through your approved account</small></div><a className="pkr-primary-outline" href="/support">Recovery guide</a></div>
    <div className="settings-row"><div><strong>Native biometric unlock</strong><small>Requires supported native device and secure credential storage. Not enabled by this web page.</small></div><span className="status">Device capability</span></div>
     <section className="pkr-primary-panel"><h2>Installation &amp; help</h2><p>Reconnect this browser or install PKR on your device.</p><div className="pkr-account-actions">
     <button type="button" className="pkr-primary-outline" onClick={()=>router.push('/install'+(selected?'?group='+encodeURIComponent(selected):''))}>Install / reconnect PKR ↗</button>
     <a className="pkr-primary-outline" href="/support">Help &amp; support ↗</a>
     </div></section>
   <section className="pkr-primary-panel">
    <h2>App version & updates</h2>
    <div data-testid="app-version-settings">
     <p>Running version <code data-testid="running-app-version" data-version={appUpdate.runningVersion} title={appUpdate.runningVersion}>{appUpdate.runningVersion.slice(0,12)}</code></p>
     <p role="status">{appUpdate.status==='checking'?'Checking for an app update…':
       appUpdate.status==='available'?'An app update is ready.':
       appUpdate.status==='current'?'You are using the latest app version.':
       appUpdate.error||'Check whether a newer PKR version is available.'}</p>
     <div className="pkr-account-actions">
      <button type="button" className="pkr-primary-outline" disabled={appUpdate.status==='checking'} onClick={()=>void appUpdate.checkForUpdates()}>Check for updates</button>
      <button type="button" className="pkr-primary-outline" onClick={appUpdate.refresh}>Refresh app</button>
      <button type="button" className="pkr-primary-outline" onClick={()=>void copyDisplayDetails()}>Copy display details</button>
     </div>
     <p>Refreshing keeps your saved games and device sign-in. Save any unfinished form entries first.</p>
     <p>The new PKR Power Play home-screen icon is included. Your phone may keep an older icon cached even after PKR updates. See the <a href="/install">installation guide</a> before removing an existing shortcut: confirm your pending changes are synced and that you can restore your approved account.</p>
     {appUpdate.notice&&<p role="status">{appUpdate.notice}</p>}
     {displayNotice&&<p role="status">{displayNotice}</p>}
     {displayDetails&&<label className="pkr-account-label">Display details
      <textarea readOnly value={displayDetails} rows={10} onFocus={event=>event.currentTarget.select()}/>
     </label>}
    </div>
   </section>

    <div className="settings-row"><div><strong>Account session</strong><small>Synchronise pending game changes before signing out.</small></div><button type="button" className="pkr-primary-outline" onClick={()=>void signOut()}>Sign out</button></div>
   </section>
   <section id="settings-panel-notifications" className="pkr-settings-area" hidden={area!=='notifications'} aria-label="Notifications">
    <header className="pkr-settings-area-heading"><h2>Notification preferences</h2><p>Control which alerts you receive on this device.</p></header>
    <div className="settings-row"><div><strong>Notification centre</strong><small>Actionable updates from your club</small></div><button className="pkr-primary-outline" type="button" onClick={()=>router.push('/account/notifications')}>Open notifications <PkrGlyph name="chevron-right" size={17}/></button></div>
   <section className="pkr-primary-panel">
    <h2>Notifications for this club</h2>
    {!selected?<p>No club is connected to this account yet.</p>:<>
      <p className="pkr-account-status">Device: {installed?'PKR installed':installed===false?'Browser version':'Checking'} · Notifications: {subscribed===null?'checking':subscribed?'enabled':'not registered'} · Permission: {permission}</p>
      <p>Push notifications are free. Delivery and notification volume are controlled by your phone's operating system.</p>
      <div className="pkr-account-actions">
       {!subscribed?<button className="pkr-primary-action" type="button" disabled={busy} onClick={()=>void enable()}>{busy?'Checking…':'Enable notifications'}</button>:
        <button className="pkr-primary-outline" type="button" disabled={busy} onClick={()=>void disable()}>Disable for this club</button>}
       
       <button type="button" className="pkr-primary-outline" onClick={()=>router.push('/install?group='+encodeURIComponent(selected))}>Phone setup guide ↗</button>
      </div>
      {canManage&&<div className="pkr-account-notification-summary">
       <strong>Member notification setup</strong>
       {registrations?<p>{registeredDevices} of {registrations.length} members have at least one registered device. Registration does not guarantee delivery.</p>:
        <p>Device registration data is unavailable. This does not mean notifications are off.</p>}
       <button type="button" className="pkr-primary-outline" onClick={()=>router.push('/events/'+encodeURIComponent(selected)+'?tab=members&view=roster')}>View players and devices →</button>
      </div>}
    </>}
   </section>
   <NotificationCategorySettings eventId={selected}/>

   <section className="pkr-primary-panel">
    <h2>Sounds & accessibility</h2>
    <ForegroundSoundToggle/>
    <p>In-app sounds work while PKR is open. Background alerts follow your phone's settings; PKR cannot override Silent mode.</p>
   </section>
     <details className="pkr-settings-advanced"><summary>Notification appearance &amp; test delivery</summary>
      <NotificationStyleTester canSendReal={Boolean(selected&&subscribed)} realBusy={busy} realStatus={pushTestResult} onSendReal={test}/>
     </details>
   </section>
   <section id="settings-panel-profile" className="pkr-settings-area" hidden={area!=='profile'} aria-label="Subscription">
    <section className="v5-settings-panel">
     <header className="pkr-settings-area-heading"><h2>Subscription &amp; entitlement</h2><p>Current account access and billing management</p></header>
     <div className="account-kv"><span>Subscription</span><strong>{user?.plan?billingAccessLabel(user):'Account details unavailable'}</strong><span>Existing lifetime access</span><strong>{user?.plan==='lifetime'?'Lifetime plan recorded':user?'Not recorded on this account':'Not verified'}</strong><span>Web billing</span><strong>{user?.billing_portal_available||user?.has_payment?'Billing management available':'Billing portal not available'}</strong></div>
     <div className="pkr-account-actions">{(user?.billing_portal_available||user?.has_payment)&&<button type="button" className="pkr-primary-outline" disabled={busy} onClick={()=>void managePlan()}>Billing, invoices &amp; cancellation ↗</button>}<a className="pkr-primary-outline" href="/support">Subscription &amp; account help ↗</a></div>
     <p>Existing lifetime and other recorded entitlements remain unchanged. Manage an existing subscription through its original billing channel; do not start another subscription merely to restore access.</p>
    </section>
   </section>
   <section id="settings-panel-privacy" className="pkr-settings-area" hidden={area!=='privacy'} aria-label="Privacy and account data">
    <header className="pkr-settings-area-heading"><h2>Privacy &amp; account data</h2><p>Control your own information</p></header>
    <div className="settings-row"><div><strong>My records</strong><small>Saved results and financial history in this club</small></div><button type="button" className="pkr-primary-outline" disabled={!user||!selected} onClick={()=>{if(user&&selected)router.push(profileHref(selected,user.id,'results'))}}>View my records</button></div>
    <div className="settings-row"><div><strong>Account recovery</strong><small>Restore your original linked identity</small></div><a className="pkr-primary-outline" href="/support">Recovery guide</a></div>
    <div className="settings-row"><div><strong>Account deletion</strong><small>Review verified account deletion and data retention</small></div><a className="pkr-primary-outline" href="/account/deletion">Manage account deletion</a></div>
    <div className="settings-row"><div><strong>Privacy and support contact</strong><small>Contact PKR about a request for your personal data</small></div><a className="pkr-primary-outline" href="mailto:support@mypkr.app">Contact support</a></div>
    <div className="pkr-account-actions"><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="/responsible-use">Responsible use</a></div>
    <div className="settings-row"><div><strong>Account access</strong><small>Return to the workspace or sign out after synchronising</small></div><div className="pkr-account-actions"><button type="button" className="pkr-primary-outline" onClick={()=>router.push('/dashboard')}>Back to Home</button><button type="button" className="pkr-primary-outline" onClick={()=>void signOut()}>Sign out</button></div></div>
   </section>
  </div>
 </div></main>;
}
