// N04-N06: presentation and local evidence only; no permission request or send.
export type Permission='granted'|'denied'|'default'|'unsupported'|'unknown';
export type DevicePlatform='ios'|'android'|'desktop';
export type DeliveryEvidence={version:1;testedAt:number;outcome:'accepted'|'refused'|'unverified';receivedAt:number|null};
export function deliveryEvidence(ack:unknown,now=Date.now()):DeliveryEvidence{
 const a=ack as {accepted?:unknown;meaning?:unknown}|null;
 const valid=a&&['push_service_accepted_not_device_received','expo_queue_accepted_not_device_delivered'].includes(String(a.meaning))&&typeof a.accepted==='boolean';
 return {version:1,testedAt:now,outcome:valid?(a!.accepted?'accepted':'refused'):'unverified',receivedAt:null};
}
export function parseEvidence(raw:string|null,now=Date.now()):DeliveryEvidence|null{
 try{const e=JSON.parse(raw||'null');if(!e||e.version!==1||!Number.isSafeInteger(e.testedAt)||e.testedAt<=0||e.testedAt>now||!['accepted','refused','unverified'].includes(e.outcome)||!(e.receivedAt===null||e.outcome==='accepted'&&Number.isSafeInteger(e.receivedAt)&&e.receivedAt>=e.testedAt&&e.receivedAt<=now))return null;
 return {version:1,testedAt:e.testedAt,outcome:e.outcome,receivedAt:e.receivedAt};}catch{return null}
}
export function confirmEvidence(e:DeliveryEvidence|null,expected:number,now=Date.now()):DeliveryEvidence|null{
 if(!e||e.outcome!=='accepted'||e.testedAt!==expected||e.receivedAt!==null||now<expected)return null;
 return {...e,receivedAt:now};
}
// The caller computes a SHA-256 digest of user, club and current device identity.
// No session token, subscription endpoint or provider token is stored here.
export function evidenceKey(digest:string):string|null{return /^[a-f0-9]{64}$/.test(digest)?'pkr.delivery.v1.'+digest:null}
export const permissionLabel=(p:Permission)=>({granted:'Allowed',denied:'Blocked',default:'Not requested',unsupported:'Unsupported',unknown:'Not verified'}[p]);
export const registrationLabel=(r:boolean|null)=>r===true?'Registered for this club':r===false?'Not registered for this club':'Not verified';
export function evidenceLabel(e:DeliveryEvidence|null):string{
 if(!e)return 'No verified test recorded for this account, club and device.';
 const at=new Date(e.testedAt).toLocaleString('en-AU');
 if(e.receivedAt!==null)return 'Test sent '+at+'; you confirmed receipt '+new Date(e.receivedAt).toLocaleString('en-AU')+'.';
 return 'Last test '+at+' · '+(e.outcome==='accepted'?'Push service accepted; device receipt not confirmed.':e.outcome==='refused'?'Push service did not accept the test.':'Send or delivery could not be verified.');
}
export function setupHelp(platform:DevicePlatform,installed:boolean,permission:Permission,native=false):string{
 if(platform==='ios'&&!installed&&!native)return 'Open PKR in Safari, tap Share, then Add to Home Screen. Open that icon, sign in and recheck notifications.';
 if(permission==='denied')return native&&platform==='android'?'Open Android Settings → Apps → PKR → Notifications and allow notifications. Return to PKR and recheck.':platform==='ios'?'Open phone Settings → Notifications → PKR and allow notifications. Return to PKR and recheck.':platform==='android'?'Allow notifications for PKR or your browser in Android Settings → Apps → Notifications. Also check site permissions, then recheck.':'Open the browser site permissions for this PKR site, allow notifications, then recheck.';
 if(permission==='unsupported')return 'Use a supported browser or the installed PKR app. Saved alerts remain available in your inbox.';
 if(permission==='unknown')return 'Check connectivity and recheck. PKR cannot verify the device status yet.';
 return permission==='default'?'Use Enable notifications when you are ready. PKR will not request permission just by checking status.':'Check your club registration and send a test. Your phone controls actual delivery and sound.';
}
