'use client';

import {useEffect,useState} from 'react';
import {canUsePush,getNotificationPermission,isIOS,isPWAInstalled,showTestNotification} from '@/lib/push';
import './notification-style.css';

export const notificationSamples = {
 game:{label:'Game night',type:'GAME NIGHT',title:'The table is set',message:'A new poker night is scheduled. Open PKR to view details and RSVP.',tone:'blue'},
 rsvp:{label:'RSVP',type:'RSVP UPDATE',title:'Your seat is confirmed',message:'You are on the list for the next game night.',tone:'lime'},
 results:{label:'Results',type:'GAME RESULTS',title:'The results are in',message:'Your latest game results and standings are ready.',tone:'blue'},
 payment:{label:'Payments',type:'PAYMENT UPDATE',title:'Settlement to review',message:'A payment record needs your attention in PKR.',tone:'lime'},
 host:{label:'Host alerts',type:'HOST ACTION',title:'Player approval needed',message:'A player has requested access to your club.',tone:'coral'},
} as const;

type SampleKey=keyof typeof notificationSamples;

export default function NotificationStyleTester({
  canSendReal,realBusy,realStatus,onSendReal,
}:{
  canSendReal:boolean;
  realBusy:boolean;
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
    if(!canSendReal||realBusy)return;
    // A real push checks delivery; do not display a synthetic banner as proof.
    void onSendReal();
  }

  const displayed=shown?notificationSamples[shown.key]:null;

  return <section className="pkr-primary-panel pkr-notify-lab" data-testid="notification-style-settings">
    <div className="pkr-notify-lab-heading">
      <div>
        <span className="pkr-notify-overline">OPTION C · THE NIGHT IS ON</span>
        <h2>Notification appearance & tests</h2>
        <p>See how a PKR banner looks at the top of the app, then test the notification your phone displays.</p>
      </div>
      <img src="/brand/pkr-option-c-icon-v1-192.png" alt="PKR Option C app icon" width={62} height={62}/>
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
      <img src="/brand/pkr-option-c-icon-v1-192.png" alt="" width={49} height={49}/>
      <div className="pkr-notify-sample-copy">
        <span>{sample.type} <b>·</b> PKR</span>
        <strong>{sample.title}</strong>
        <p>{sample.message}</p>
      </div>
      <span className="pkr-notify-sample-dot" aria-hidden="true"/>
    </div>
    <div className="pkr-account-actions pkr-notify-actions">
      <button type="button" className="pkr-notify-preview-button"
        onClick={showBanner} data-testid="preview-top-notification">Preview top banner</button>
      <button type="button" className="pkr-primary-outline" disabled={!deviceReady||sendingDevice}
        onClick={()=>void localDeviceTest()} data-testid="test-local-device-notification">
        {sendingDevice?'Requesting…':'Test device appearance'}
      </button>
      <button type="button" className="pkr-primary-outline" disabled={!canSendReal||realBusy}
        onClick={sendRealTest} data-testid="test-real-push-notification">
        {realBusy?'Sending…':'Send real push test'}
      </button>
    </div>
    <p className="pkr-notify-explain">The top banner is a visual preview only. Device appearance tests require permission but do not contact the PKR server. The real push test checks server-to-device delivery and requires registration for your selected club.</p>
    <p className="pkr-notify-explain">Phone notification colours, text layout and sound are controlled by iOS or Android. PKR supplies its official icon, title and message.</p>
    {!deviceReady&&<p className="pkr-notify-explain">To test a phone notification, enable notifications above and open the installed PKR app (required on iPhone).</p>}
    {deviceStatus&&<p role="status" className="pkr-notify-device-status">{deviceStatus}</p>}
    {realStatus&&<p role="status" className="pkr-notify-device-status" data-testid="real-push-test-result">{realStatus}</p>}

    {displayed&&<div className="pkr-notify-top-layer" data-testid="notification-top-banner">
      <div className={'pkr-notify-top-card pkr-notify-top-card--'+displayed.tone} role="status" aria-label="PKR notification preview">
        <img src="/brand/pkr-option-c-icon-v1-192.png" alt="" width={50} height={50}/>
        <div className="pkr-notify-top-copy">
          <span className="pkr-notify-top-kicker">{displayed.type} · PKR PREVIEW</span>
          <strong>{displayed.title}</strong>
          <p>{displayed.message}</p>
        </div>
        <button type="button" className="pkr-notify-top-close" aria-label="Dismiss notification preview"
          onClick={()=>setShown(null)}>×</button>
      </div>
    </div>}
  </section>;
}

