'use client';

import {useEffect,useState} from 'react';
import {canUsePush,getNotificationPermission,isIOS,isPWAInstalled,showTestNotification} from '@/lib/push';
import './notification-style.css';
import {pushTestButtonLabel} from '@/lib/push-test-retry';

export const notificationSamples = {
 game:{label:'Game night',type:'GAME NIGHT',title:'The night is on.',message:'A new game is scheduled. Check the details and RSVP.',tone:'blue'},
 rsvp:{label:'RSVP',type:'RSVP UPDATE',title:'Your seat is confirmed',message:'You are on the list. See who else is playing.',tone:'lime'},
 results:{label:'Results',type:'GAME RESULTS',title:'The results are in',message:'See your game results and the updated standings.',tone:'blue'},
 payment:{label:'Payments',type:'PAYMENT UPDATE',title:'Settlement to review',message:'A payment record needs your attention.',tone:'lime'},
 host:{label:'Host alerts',type:'HOST ACTION',title:'Approval needed',message:'A player has requested access to your club.',tone:'coral'},
} as const;

type SampleKey=keyof typeof notificationSamples;

export default function NotificationStyleTester({
  canSendReal,realBusy,realStatus,onSendReal,retrySeconds=0,
}:{
  canSendReal:boolean;
  realBusy:boolean;
  retrySeconds?:number;
  realStatus:string;
  onSendReal:()=>Promise<void>;
}){
  const [selected,setSelected]=useState<SampleKey>('game');
  const [shown,setShown]=useState<{key:SampleKey;sequence:number}|null>(null);
  const [sendingDevice,setSendingDevice]=useState(false);
  const [deviceStatus,setDeviceStatus]=useState('');
  const [mounted,setMounted]=useState(false);
  useEffect(()=>setMounted(true),[]);
  const deviceReady=mounted&&canUsePush()&&
    getNotificationPermission()==='granted'&&(!isIOS()||isPWAInstalled());
  const sample=notificationSamples[selected];

  useEffect(()=>{
    if(!shown)return;
    const timer=window.setTimeout(()=>setShown(null),9000);
    return()=>window.clearTimeout(timer);
  },[shown]);

  function showBanner(){
    setShown({key:selected,sequence:Date.now()});
    setDeviceStatus('');
  }

  async function localDeviceTest(){
    if(sendingDevice||!deviceReady)return;
    setSendingDevice(true);setDeviceStatus('');
    try{
      const ok=await showTestNotification();
      setDeviceStatus(ok?
        'Local device notification requested. Check your notification centre. This does not test server delivery.':
        'The device could not display the sample. Check notification permission and your PWA installation.');
    }catch{
      setDeviceStatus('The device notification could not be displayed. Check your device settings.');
    }finally{setSendingDevice(false)}
  }

  function sendRealTest(){
    if(!canSendReal||realBusy||retrySeconds>0)return;
    // A real push checks delivery; do not display a synthetic banner as proof.
    void onSendReal();
  }

  const displayed=shown?notificationSamples[shown.key]:null;

  return <section className="pkr-primary-panel pkr-notify-lab" data-testid="notification-style-settings">
    <div className="pkr-notify-lab-heading">
      <div>
        <span className="pkr-notify-overline">POWER PLAY · THE NIGHT IS ON</span>
        <h2>Notification appearance & tests</h2>
        <p>Two separate styles: a fully branded banner inside PKR, and the standard iPhone or Android notification.</p>
      </div>
      <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="PKR Power Play app icon" width={62} height={62}/>
    </div>

    <label className="pkr-notify-type-label" htmlFor="pkr-notify-example">
      Notification example
      <select id="pkr-notify-example" aria-label="Notification example" value={selected}
        onChange={event=>setSelected(event.target.value as SampleKey)}>
        {(Object.keys(notificationSamples) as SampleKey[]).map(key=>
          <option key={key} value={key}>{notificationSamples[key].label}</option>)}
      </select>
    </label>

    <div className={'pkr-notify-sample pkr-notify-sample--'+sample.tone} data-testid="notification-style-sample">
      <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="" width={49} height={49}/>
      <div className="pkr-notify-sample-copy">
        <span>{sample.type} <b>·</b> PKR</span>
        <strong>{sample.title}</strong>
        <p>{sample.message}</p>
      </div>
      <span className="pkr-notify-sample-dot" aria-hidden="true"/>
    </div>
    <div className="pkr-account-actions pkr-notify-actions">
      <button type="button" className="pkr-notify-preview-button"
        onClick={showBanner} data-testid="preview-top-notification">Show PKR in-app banner</button>
      <button type="button" className="pkr-primary-outline" disabled={!deviceReady||sendingDevice}
        onClick={()=>void localDeviceTest()} data-testid="test-local-device-notification">
        {sendingDevice?'Requesting…':'Test device appearance'}
      </button>
      <button type="button" className="pkr-primary-outline" disabled={!canSendReal||realBusy||retrySeconds>0}
        onClick={sendRealTest} data-testid="test-real-push-notification">
        {pushTestButtonLabel(retrySeconds,'Send real push test',realBusy)}
      </button>
    </div>
    <p className="pkr-notify-explain">The bright PKR banner is an in-app example only. The device appearance button shows a genuine system notification without sending it from the server. The real push test checks server acceptance for this club.</p>
    <p className="pkr-notify-explain">iPhone and Android choose the background, text colours, alert sound and layout of system banners. On iPhone, the notification icon comes from your installed PKR Home Screen app, which can remain cached.</p>
    <div className="pkr-notify-icon-help">
      <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="New blue, coral and citron PKR icon" width={43} height={43}/>
      <p><strong>Still seeing an older PKR icon?</strong> The iPhone's installed app icon is outdated. First finish and sync any unsaved game actions and confirm you can sign in again. Then remove the old Home Screen shortcut, <a href="/install">reinstall PKR using Safari</a>, and enable notifications again for your clubs. Simply refreshing the page may not update the iPhone icon.</p>
    </div>
    {!deviceReady&&<p className="pkr-notify-explain">To test a phone notification, enable notifications above and open the installed PKR app (required on iPhone).</p>}
    {deviceStatus&&<p role="status" className="pkr-notify-device-status">{deviceStatus}</p>}
    {realStatus&&<p role="status" className="pkr-notify-device-status" data-testid="real-push-test-result">{realStatus}</p>}

    {displayed&&<div className="pkr-notify-top-layer" data-testid="notification-top-banner">
      <div className={'pkr-notify-top-card pkr-notify-top-card--'+displayed.tone} role="status" aria-label="PKR notification preview">
        <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="" width={50} height={50}/>
        <div className="pkr-notify-top-copy">
          <span className="pkr-notify-top-kicker"><span className="pkr-notify-live-dot" aria-hidden="true"/>PKR <b> / </b> {displayed.type}</span>
          <strong>{displayed.title}</strong>
          <p>{displayed.message}</p>
        </div>
        <button type="button" className="pkr-notify-top-close" aria-label="Dismiss notification preview"
          onClick={()=>setShown(null)}>×</button>
      </div>
    </div>}
  </section>;
}

