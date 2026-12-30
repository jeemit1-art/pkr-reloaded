'use client';

import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,getToken} from '@/lib/api';
import {
  canUsePush,isIOS,isSafari,isPWAInstalled,isInAppBrowser,
  ensurePushForRoom,isPushSubscribedToEvent,subscribePush,sendRealTestNotification
} from '@/lib/push';
import ForegroundSoundToggle from '@/components/ForegroundSoundToggle';
import {usePushTestRetry} from '@/lib/use-push-test-retry';
import {pushTestButtonLabel} from '@/lib/push-test-retry';
import PkrBrandMark from '@/components/PkrBrandMark';
import PkrGlyph from '@/components/PkrGlyph';
import './guided-setup.css';

type Platform='ios'|'android'|'desktop';
type InstallPromptEvent=Event&{
  prompt:()=>Promise<void>;
  userChoice:Promise<{outcome:'accepted'|'dismissed'}>;
};
const verifiedKey=(room:string)=>'pkr:test-confirmed:'+room;
const confirmedKey=(room:string)=>'pkr:setup-last-tested:'+room;

export default function InstallGuide(){
  const router=useRouter();
  const [group,setGroup]=useState('');
  const retrySeconds=usePushTestRetry(group);
  const [rooms,setRooms]=useState<Array<{id:string;name:string}>>([]);
  const [deviceReady,setDeviceReady]=useState(false);
  const [roomStatus,setRoomStatus]=useState<'loading'|'ready'|'error'>('loading');
  const [roomRetry,setRoomRetry]=useState(0);
  const [platform,setPlatform]=useState<Platform>('desktop');
  const [installed,setInstalled]=useState(false);
  const [permission,setPermission]=useState<NotificationPermission|'unsupported'>('unsupported');
  const [subscribed,setSubscribed]=useState(false);
  const [checking,setChecking]=useState(true);
  const [sessionPresent,setSessionPresent]=useState(false);
  const [browserName,setBrowserName]=useState('');
  const [prompt,setPrompt]=useState<InstallPromptEvent|null>(null);
  const [busy,setBusy]=useState(false);
  const [transferBusy,setTransferBusy]=useState(false);
  const [transferCode,setTransferCode]=useState('');
  const [transferExpires,setTransferExpires]=useState(0);
  const [testAccepted,setTestAccepted]=useState(false);
  const [testConfirmed,setTestConfirmed]=useState(false);
  const [notice,setNotice]=useState('');
  const [noticeArea,setNoticeArea]=useState<'install'|'alerts'>('install');
  const [copied,setCopied]=useState(false);

  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    const id=query.get('group')||'';
    setGroup(id);
    const signed=!!getToken();
    setSessionPresent(signed);
    const detect=()=>{
      setPlatform(isIOS()||(/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1)?'ios':/android/i.test(navigator.userAgent)?'android':'desktop');
      setInstalled(isPWAInstalled());
      setPermission('Notification' in window?Notification.permission:'unsupported');
      setBrowserName(isInAppBrowser()?'in-app':isSafari()?'safari':'other');
      setSessionPresent(!!getToken());
    };
    detect();setDeviceReady(true);
    const onPrompt=(e:Event)=>{e.preventDefault();setPrompt(e as InstallPromptEvent)};
    const onInstalled=()=>{setPrompt(null);detect()};
    const onVisible=()=>{if(document.visibilityState==='visible')detect()};
    window.addEventListener('beforeinstallprompt',onPrompt);
    window.addEventListener('appinstalled',onInstalled);
    window.addEventListener('focus',detect);
    document.addEventListener('visibilitychange',onVisible);
    return()=>{
      window.removeEventListener('beforeinstallprompt',onPrompt);
      window.removeEventListener('appinstalled',onInstalled);
      window.removeEventListener('focus',detect);
      document.removeEventListener('visibilitychange',onVisible);
    };
  },[]);

  useEffect(()=>{
    if(!deviceReady||!sessionPresent){setRooms([]);setRoomStatus('loading');return;}
    let alive=true;setRoomStatus('loading');
    api.events.list().then(list=>{
      if(!alive)return;
      const available=list.filter(room=>room.status!=='ended').map(room=>({id:room.id,name:room.name}));
      setRooms(available);setRoomStatus('ready');
      setGroup(current=>current|| (available.length===1?available[0].id:''));
    }).catch(()=>{if(alive){setRooms([]);setRoomStatus('error');}});
    return()=>{alive=false};
  },[deviceReady,sessionPresent,roomRetry]);
  const selectedRoom=roomStatus==='ready'?rooms.find(room=>room.id===group):undefined;
  const authorised=Boolean(sessionPresent&&selectedRoom);
  useEffect(()=>{
    setTestAccepted(false);setTestConfirmed(false);
    if(!group||!authorised){setChecking(false);setSubscribed(false);return;}
    let alive=true;
    setSubscribed(false);setChecking(true);
    setSubState();
    async function check(){
      try{
        const actual=await ensurePushForRoom(group);
        if(alive)setSubscribed(actual);
      }catch{if(alive)setSubscribed(false);}
      finally{if(alive)setChecking(false);}
    }
    function setSubState(){
      try{setTestConfirmed(localStorage.getItem(verifiedKey(group))==='yes');}
      catch{setTestConfirmed(false);}
    }
    void check();
    const refresh=()=>{if(document.visibilityState==='visible')void check()};
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('pkr:push-changed',refresh);
    return()=>{
      alive=false;
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('pkr:push-changed',refresh);
    };
  },[group,authorised,installed]);

  useEffect(()=>{
    if(!transferExpires)return;
    const timer=window.setTimeout(()=>{setTransferCode('');setTransferExpires(0);},Math.max(0,transferExpires-Date.now()));
    return()=>window.clearTimeout(timer);
  },[transferExpires]);

  const registered=authorised&&subscribed&&permission==='granted';
  const complete=installed&&registered;
  const platformLabel=platform==='ios'?'iPhone or iPad':platform==='android'?'Android phone or tablet':'Desktop or laptop';
  const recommendedBrowser=platform==='ios'?'Safari':platform==='android'?'Chrome':'Chrome or Edge';
  const switchBrowser=browserName==='in-app'||(platform==='ios'&&browserName!=='safari');
  const setupStatus=!deviceReady?'Checking your device…':complete&&testConfirmed?'Setup complete':complete?'Notifications connected':installed?'PKR opened as an app':'Ready to get started';
  const installUrl=typeof window==='undefined'?'https://mypkr.app/install':
    window.location.origin+'/install'+(group?'?group='+encodeURIComponent(group):'');
  const roomUrl=authorised?'/dashboard?room='+encodeURIComponent(group):'/dashboard';
  const nextStep=!installed?'pkr-setup-install':!authorised?'pkr-setup-account':'pkr-setup-alerts';

  function showNotice(message:string){setNotice(message);}
  async function copy(value:string,message:string){
    setNoticeArea('install');
    try{
      await navigator.clipboard.writeText(value);
      setCopied(value===installUrl);showNotice(message);
    }catch{showNotice('Copy was blocked by this browser. Select and copy the link manually.');}
  }
  async function installAndroid(){
    if(!prompt)return;
    setNoticeArea('install');
    try{
      await prompt.prompt();
      const choice=await prompt.userChoice;
      if(choice.outcome==='accepted')
        showNotice('Installation accepted. Find the PKR icon on your Home Screen and open it to finish setting up alerts.');
      else showNotice('You can continue using PKR in your browser. The setup reminder stays available.');
      setPrompt(null);
    }catch{showNotice('Use Chrome’s browser menu to choose Install app or Add to Home Screen.');}
  }
  async function generateCode(){
    if(transferBusy)return;
    setTransferBusy(true);setNoticeArea('install');setNotice('');
    try{
      const result=await api.auth.transferStart();
      setTransferCode(result.code);setTransferExpires(Date.now()+Math.max(0,Math.min(300,result.expires_in||300))*1000);
      showNotice('Keep this code private. Enter it on the Player login screen in the installed PKR app within five minutes.');
    }catch(e:any){showNotice(e?.message||'Could not create a transfer code. Check you are signed in to your original browser.');}
    finally{setTransferBusy(false);}
  }
  async function enable(){
    if(busy||!group||!authorised)return;
    setBusy(true);setNoticeArea('alerts');setNotice('');
    try{
      if(platform==='ios'&&!installed){
        showNotice('On iPhone, first open PKR from its Home Screen icon. Then come back to this step.');return;
      }
      if(!canUsePush()||!('Notification' in window)){
        showNotice('This browser cannot receive PKR push alerts. Open the installed PKR icon or use a supported browser.');return;
      }
      if(Notification.permission==='denied'){
        showNotice('Notifications are blocked by your phone. Change the PKR notification setting, then return to this page.');return;
      }
      const response=Notification.permission==='granted'?'granted':await Notification.requestPermission();
      setPermission(response);
      if(response!=='granted'){
        showNotice('Notifications were not allowed. You can try again when your phone permits it.');return;
      }
      const me=await api.auth.me();
      const registered=await subscribePush(group,me.id,me.name);
      const verified=registered&&await isPushSubscribedToEvent(group);
      setSubscribed(verified);
      if(!verified)showNotice('PKR could not confirm this device. Check your internet connection and group membership, then retry.');
      else showNotice('Notifications are registered for your poker room. Send a real test to confirm it appears on your phone.');
    }catch(e:any){showNotice(e?.message||'Notifications could not be connected.');}
    finally{setBusy(false);}
  }
  async function test(){
    if(!group||!registered||busy||retrySeconds>0)return;
    setBusy(true);setNotice('');setTestAccepted(false);
    try{
      const accepted=await sendRealTestNotification(group);
      setTestAccepted(accepted);
      setTestConfirmed(false);
      try{localStorage.removeItem(verifiedKey(group));}catch{}
      if(accepted){
        try{localStorage.setItem(confirmedKey(group),String(Date.now()));}catch{}
        showNotice('A real test was accepted by the push service. Check your phone’s notification centre, then confirm below whether it appeared.');
      }else showNotice('The notification service did not accept the test. Return to Enable alerts and reconnect this room.');
    }catch(e:any){showNotice(e?.message||'The notification test could not be sent.');}
    finally{setBusy(false);}
  }
  function confirmTest(){
    if(!registered||!testAccepted)return;
    setTestConfirmed(true);setTestAccepted(false);
    try{localStorage.setItem(verifiedKey(group),'yes')}catch{}
    showNotice('You confirmed seeing the test on this device. PKR cannot override Silent Mode, Focus or your notification volume.');
  }

  function chooseRoom(id:string){
    setGroup(id);setSubscribed(false);setTestConfirmed(false);setTestAccepted(false);setNotice('');
    const url=new URL(window.location.href);
    if(id)url.searchParams.set('group',id);else url.searchParams.delete('group');
    window.history.replaceState(window.history.state,'',url.pathname+url.search);
  }
  function continueToPKR(){router.push(sessionPresent?roomUrl:'/mobile-login');}

  return <main className="pkr-onboarding pkr-install-vnext pkr-guided-setup pkr-setup-modern" data-testid="friendly-install-guide" data-platform={deviceReady?platform:'checking'}>
    <div className="pkr-setup-shell">
      <header className="pkr-setup-hero">
        <div className="pkr-setup-hero-copy">
          <a href={sessionPresent?'/dashboard':'/'} className="pkr-setup-brand" aria-label="PKR home"><PkrBrandMark decorative={false}/></a>
          <h1>Device setup</h1>
          <p>Install PKR if you prefer, connect your existing account and enable the alerts you want.</p>
          <div className="pkr-setup-hero-actions">
            <a className="pkr-setup-primary" href={"#"+nextStep}>{complete?'Check your setup':'Start setup'} <PkrGlyph name="chevron-right"/></a>
            <button type="button" className="pkr-setup-hero-secondary" onClick={continueToPKR}>{sessionPresent?'Continue in browser':'Sign in / get access'}</button>
          </div>
        </div>
        <div className="pkr-setup-device-preview" aria-label="PKR on your device">
          <div className="pkr-setup-preview-screen">
            <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="PKR home-screen app icon" width={76} height={76}/>
            <strong>PKR</strong>
            <div className="pkr-setup-preview-alert"><PkrGlyph name="bell" size={21}/><span><strong>Game night</strong><small>New game invitation</small></span></div>
            <div className="pkr-setup-preview-alert"><PkrGlyph name="trophy" size={21}/><span><strong>Results &amp; payments</strong><small>Your club records</small></span></div>
          </div>
          <small>Illustrative device preview</small>
        </div>
      </header>
      <section className="pkr-setup-benefits" aria-label="Why install PKR">
        <div><PkrGlyph name="phone" size={24}/><span><strong>Quick access</strong><small>Open PKR from your Home Screen</small></span></div>
        <div><PkrGlyph name="bell" size={24}/><span><strong>Stay informed</strong><small>Game reminders, results and settlement alerts</small></span></div>
        <div><PkrGlyph name="shield-check" size={24}/><span><strong>Keep your account</strong><small>Use the same approved membership</small></span></div>
      </section>
      <div className="pkr-setup-layout" id="pkr-setup-next">
        <aside className="pkr-setup-sidebar">
          <section className="pkr-setup-panel pkr-setup-checklist">
            <span className="pkr-setup-kicker">YOUR SETUP</span>
            <h2>{setupStatus}</h2>
            <div className="pkr-setup-device"><PkrGlyph name="phone"/><div><strong>{deviceReady?platformLabel:'Detecting your device'}</strong><small>{deviceReady?(installed?'Running as installed app':switchBrowser?'Browser switch recommended':browserName==='safari'?'Safari browser':'Browser version'):'Please wait a moment'}</small></div></div>
            <ol className="pkr-setup-progress" aria-label="Setup progress">
              <li data-status={installed?'done':'next'}><span>{installed?'✓':'1'}</span><div><strong>Add PKR</strong><small>{installed?'Installed app opened':'Home Screen or desktop app'}</small></div></li>
              <li data-status={authorised?'done':installed?'next':'pending'}><span>{authorised?'✓':'2'}</span><div><strong>Connect your account</strong><small>{authorised?selectedRoom!.name:sessionPresent?(roomStatus==='loading'?'Checking club access':'Club access needs attention'):'Sign in or restore your membership'}</small></div></li>
              <li data-status={registered?'done':installed&&authorised?'next':'pending'}><span>{registered?'✓':'3'}</span><div><strong>Enable notifications</strong><small>{registered?(testConfirmed?'Test received':'Registered · test recommended'):'Optional alerts for your club'}</small></div></li>
            </ol>
            <p>Installing PKR is optional. You can use the website without installing it.</p>
          </section>
          <section className="pkr-setup-panel pkr-setup-club">
            <h2>Your poker club</h2>
            {!deviceReady?<p role="status">Checking this device…</p>:!sessionPresent?<><p>Sign in to see your clubs. This setup link does not grant club membership.</p><button type="button" className="pkr-setup-secondary" onClick={()=>router.push('/mobile-login')}>Sign in or restore access</button></>:roomStatus==='loading'?<p role="status">Checking your club membership…</p>:roomStatus==='error'?<><p role="alert">Club access could not be checked. Please retry or sign in again.</p><button type="button" className="pkr-setup-secondary" onClick={()=>setRoomRetry(n=>n+1)}>Retry club check</button><a href="/mobile-login">Sign-in help</a></>:<>
              {selectedRoom&&<p className="pkr-setup-club-name"><PkrGlyph name="check"/><strong>{selectedRoom.name}</strong></p>}
              {(rooms.length>1||(!selectedRoom&&rooms.length>0))&&<label htmlFor="pkr-setup-room">Choose your club<select id="pkr-setup-room" value={selectedRoom?.id||''} disabled={busy||checking} onChange={e=>chooseRoom(e.target.value)}><option value="">Choose a poker room</option>{rooms.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select></label>}
              {!selectedRoom&&<p>{group?'This account does not have verified access to the club in this link. Choose an available club or contact your host.':'Choose a club above, or ask your host for an invitation.'}</p>}
            </>}
          </section>
        </aside>

        <div className="pkr-setup-steps">
          {complete&&<section className="pkr-setup-panel pkr-setup-success" role="status"><PkrGlyph name="shield-check" size={32}/><div><h2>{testConfirmed?'You’re all set!':'PKR is installed and connected'}</h2><p>{testConfirmed?'You have confirmed a notification arrived on this device.':'Your device is registered for your club. Send a test below to check delivery.'}</p><button type="button" className="pkr-setup-primary" onClick={()=>router.push(roomUrl)}>Open my poker club <PkrGlyph name="chevron-right"/></button></div></section>}
          <section id="pkr-setup-install" className="pkr-setup-panel pkr-setup-step" aria-label="Step 1: Install PKR">
            <div className="pkr-setup-step-title"><span className="pkr-setup-number">{installed?'✓':'01'}</span><div><span className="pkr-setup-kicker">INSTALLATION</span><h2>{installed?'PKR is installed':'Add PKR to your device'}</h2><p>{installed?'You have opened PKR in its installed app.':'No app store download is needed. Follow the steps for this device.'}</p></div></div>
            {!deviceReady?<p role="status">Checking your device…</p>:installed?<div className="pkr-setup-inline-success"><PkrGlyph name="check"/> You can skip to your account and notifications.</div>:<>
              {switchBrowser&&<div className="pkr-setup-callout"><strong>Open this link in {recommendedBrowser} first</strong><p>{browserName==='in-app'?'You may be inside WhatsApp or another app’s browser. Its installation menu may not be available.':'Safari is the recommended way to add PKR to your Apple device.'} Copy this setup link, open {recommendedBrowser}, and paste it into the address bar.</p><button type="button" className="pkr-setup-primary" onClick={()=>void copy(installUrl,'Link copied. Open '+recommendedBrowser+' and paste it into the address bar.')}>{copied?'✓ Link copied':'Copy setup link'} <PkrGlyph name="copy"/></button><input aria-label="Setup URL to copy" value={installUrl} readOnly onFocus={e=>e.currentTarget.select()}/></div>}
              {prompt&&!switchBrowser&&platform!=='ios'&&<button type="button" className="pkr-setup-primary" onClick={()=>void installAndroid()}>Install PKR now <PkrGlyph name="install"/></button>}
              <ol className="pkr-setup-instructions">
              {platform==='ios'?<>
                <li><span>1</span><div><strong>Open Safari</strong><p>Make sure you are on this PKR page.</p></div></li>
                <li><span>2</span><div><strong>Tap Share <PkrGlyph name="share" size={17}/></strong><p>Find the Share button in Safari, then choose Add to Home Screen. You may need to scroll or open the Share menu first.</p></div></li>
                <li><span>3</span><div><strong>Tap Add</strong><p>Leave Open as Web App selected if it appears.</p></div></li>
                <li><span>4</span><div><strong>Open the PKR icon</strong><p>Return to your Home Screen and launch PKR.</p></div></li>
              </>:platform==='android'?<>
                <li><span>1</span><div><strong>Open PKR in Chrome</strong><p>Use this setup link, not an app-store search.</p></div></li>
                <li><span>2</span><div><strong>Open the three-dot menu (⋮)</strong><p>Choose Install app or Add to Home Screen.</p></div></li>
                <li><span>3</span><div><strong>Confirm and open PKR</strong><p>Launch the icon from your Home Screen or app drawer.</p></div></li>
              </>:<>
                <li><span>1</span><div><strong>Open PKR in Chrome or Edge</strong><p>Look for the install icon in the address bar or the browser’s Apps / Install menu.</p></div></li>
                <li><span>2</span><div><strong>Install if offered</strong><p>Open PKR from the installed shortcut. You can also bookmark the website and use it normally.</p></div></li>
              </>}
              </ol>
              {sessionPresent&&<div className="pkr-setup-callout"><strong>Before switching browsers</strong><p>If your existing login is in WhatsApp or another browser, you may need to restore it in the installed app. Generate a private code just before switching, then use Step 2.</p><button type="button" className="pkr-setup-secondary" disabled={transferBusy} onClick={()=>void generateCode()}>{transferBusy?'Creating…':'Generate 5-minute transfer code'}</button>
                {transferCode&&<div className="pkr-guided-transfer" role="status"><strong>{transferCode.match(/.{1,4}/g)?.join(' ')}</strong><button type="button" className="pkr-setup-secondary" onClick={()=>void copy(transferCode,'Private code copied. Enter it in the installed PKR Player login screen.')}>Copy code</button><p>Private account-access code. It expires after five minutes. Do not share it with anyone.</p></div>}
              </div>}
            </>}
            {notice&&noticeArea==='install'&&<div role="status" className="pkr-setup-notice"><PkrGlyph name="help"/><p>{notice}</p></div>}
          </section>

          <section id="pkr-setup-account" className="pkr-setup-panel pkr-setup-step" aria-label="Step 2: Connect your account">
            <div className="pkr-setup-step-title"><span className="pkr-setup-number">{authorised?'✓':'02'}</span><div><span className="pkr-setup-kicker">YOUR MEMBERSHIP</span><h2>Connect your existing account</h2><p>Keep your original profile, game history and payment records.</p></div></div>
            {authorised?<div className="pkr-setup-inline-success"><PkrGlyph name="check"/> Your account has access to {selectedRoom!.name}.</div>:<><p>Open PKR and sign in. If your account is already approved, restore that account rather than joining again as a new player.</p><button type="button" className="pkr-setup-primary" onClick={()=>router.push('/mobile-login')}>Sign in or restore access <PkrGlyph name="chevron-right"/></button></>}
            <details className="pkr-setup-faq"><summary>Already a member but asked to sign in again?</summary><div><p>In your original signed-in browser, generate the private transfer code in Step 1. In the newly installed app, choose the option to transfer your existing account, and enter the code before it expires. You don't need a second host approval for a successful account transfer.</p><a href="/mobile-login?help=transfer">Open account transfer</a><p>If you cannot access the original browser, ask your host to recover your existing membership.</p><a href="/mobile-login?help=recover">Recover existing account</a></div></details>
            <details className="pkr-setup-faq"><summary>New to PKR?</summary><div><p>Ask your host for a personal invitation. Follow that invitation and complete the club's approval process. This installation guide alone is not an invitation.</p><a href="/#join">Open invitation help</a></div></details>
          </section>

          <section id="pkr-setup-alerts" className="pkr-setup-panel pkr-setup-step" aria-label="Step 3: Enable notifications">
            <div className="pkr-setup-step-title"><span className="pkr-setup-number">{registered?'✓':'03'}</span><div><span className="pkr-setup-kicker">STAY CONNECTED</span><h2>Switch on notifications</h2><p>Get game invitations, schedule changes, results and payment reminders.</p></div></div>
            {!installed?<div className="pkr-setup-callout"><strong>Open the installed app first</strong><p>On iPhone and iPad, Home Screen installation is required for background web push notifications on supported devices. Once PKR opens from its icon, sign in and return to this setup page.</p><p>Notifications are optional. Supported browsers may also allow alerts from Account &amp; settings.</p></div>:!authorised?<div className="pkr-setup-callout"><strong>Connect your approved club first</strong><p>Notifications are linked to your membership and this device. Complete Step 2 and select your club.</p></div>:<>
              <div className="pkr-setup-status-grid"><div><small>Device permission</small><strong>{permission==='granted'?'Allowed':permission==='denied'?'Blocked':permission==='default'?'Not requested':'Unsupported'}</strong></div><div><small>Club registration</small><strong>{checking?'Checking…':registered?'Connected':'Not connected'}</strong></div></div>
              {permission==='denied'?<div className="pkr-setup-callout" role="alert"><strong>Notifications are blocked</strong><p>Open your device’s notification settings and allow alerts for PKR (or the browser where applicable). Return here after changing the permission.</p></div>:!registered?<button type="button" className="pkr-setup-primary" disabled={busy||checking||permission==='unsupported'} onClick={()=>void enable()}>{busy?'Connecting…':'Enable notifications'} <PkrGlyph name="bell"/></button>:<div className="pkr-setup-inline-success"><PkrGlyph name="check"/> Alerts are registered for this club.</div>}
              {permission==='unsupported'&&<p>This device or browser does not currently support PKR push alerts. Use a supported browser or updated device; PKR can still be used without alerts.</p>}
              {registered&&<div className="pkr-setup-test"><h3>Test your notifications</h3><p>Send a real notification, check your phone's notification centre, then confirm if it arrived.</p><button type="button" className="pkr-setup-secondary" disabled={busy||retrySeconds>0} onClick={()=>void test()}>{pushTestButtonLabel(retrySeconds,'Send a real test notification',busy)}</button>{testAccepted&&<button type="button" className="pkr-setup-primary" onClick={confirmTest}>I received the notification ✓</button>}{testConfirmed&&<p className="pkr-setup-inline-success">✓ You confirmed receiving the test.</p>}</div>}
              <details className="pkr-setup-faq"><summary>Sounds and alert preferences</summary><div><ForegroundSoundToggle/><p>Manage alert categories in <a href="/account#settings-notifications">Account &amp; settings</a>. PKR cannot override Silent Mode, Focus or device volume.</p></div></details>
            </>}
            {notice&&noticeArea==='alerts'&&<div role="status" className="pkr-setup-notice"><PkrGlyph name="help"/><p>{notice}</p></div>}
          </section>
          <section className="pkr-setup-panel pkr-setup-help"><span className="pkr-setup-kicker">NEED A HAND?</span><h2>Common questions</h2>
            <details className="pkr-setup-faq"><summary>Do I need to install PKR?</summary><div><p>No. Games, your profile, results and payment records are also available in a supported browser. Installation gives you a quick-launch icon and can enable notifications on supported devices.</p></div></details>
            <details className="pkr-setup-faq"><summary>Why can't I find Add to Home Screen?</summary><div><p>Open the link in Safari on iPhone/iPad or Chrome on Android, instead of WhatsApp’s built-in browser. On desktop, look for the install option in Chrome or Edge. Browser versions and device policies can affect which options are shown.</p></div></details>
            <details className="pkr-setup-faq"><summary>Why haven't I received a test alert?</summary><div><p>Check notification permission, Focus or Do Not Disturb, internet access, and whether you have selected the correct club. A test accepted by the push service does not guarantee it arrived. Try again after checking those settings.</p></div></details>
            <details className="pkr-setup-faq"><summary>My old PKR icon is still showing</summary><div><p>Phones can keep an older icon cached. If you want to replace it, first make sure all game changes are synced and that you can restore your login. Only then remove the old shortcut and add PKR again. Never remove an installation with unsynced changes.</p></div></details>
            <button type="button" className="pkr-setup-secondary" onClick={continueToPKR}>{sessionPresent?'Continue using PKR':'Sign in or get access'} <PkrGlyph name="chevron-right"/></button>
          </section>
        </div>
      </div>
    </div>
  </main>;
}
