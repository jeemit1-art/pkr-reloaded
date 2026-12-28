// Isolated review-worker enrollment. Never use the original worker or silently
// transfer a device subscription to another account or club.
import {api,getToken} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {cleanWorker} from './pwa';

const storageKey='pkr-clean-push-owner-v1';
type Owner={account:string;room:string;fingerprint:string|null;state:'pending'|'registered'};
type Connection={permission:NotificationPermission|'unsupported';state:'install'|'unbound'|'pending'|'registered'|'different'|'unknown';message:string};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digestOk=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function owner():Owner|null{
 const raw=localStorage.getItem(storageKey);if(!raw)return null;
 const r=JSON.parse(raw) as Owner;
 if(!r||!id(r.account)||!id(r.room)||!['pending','registered'].includes(r.state)||r.fingerprint!==null&&!digestOk(r.fingerprint)||r.state==='registered'&&!digestOk(r.fingerprint))throw Error('Saved review subscription ownership is unreadable. Do not connect another account.');
 return r;
}
function same(a:Owner|null,b:Owner|null){return JSON.stringify(a)===JSON.stringify(b)}
function store(r:Owner){localStorage.setItem(storageKey,JSON.stringify(r));if(!same(owner(),r))throw Error('Subscription ownership could not be saved.')}
function unchanged(token:string|null){if(!token||getToken()!==token)throw Error('The original signed-in session changed. Recheck account access.')}
async function access(account:string,room:string,token:string|null){unchanged(token);const r=await verifyAccess(room,account);if(!['member','cohost','host'].includes(r.role??''))throw Error('Current club membership could not be verified.');unchanged(token)}
async function fingerprint(endpoint:string){
 const u=new URL(endpoint);if(endpoint.length>2048||u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('Unexpected browser subscription endpoint.');
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
function permission(){return typeof Notification==='undefined'?'unsupported' as const:Notification.permission}
async function registration(){const reg=await cleanWorker(false);if(reg&&reg.active?.state!=='activated')throw Error('The clean review worker is not active yet.');return reg}
function serverKey(value:string){
 if(typeof value!=='string'||! /^[A-Za-z0-9_-]{87}=?$/.test(value))throw Error('The server did not return a valid push public key.');
 const b64=value.replace(/-/g,'+').replace(/_/g,'/');const raw=atob(b64+'='.repeat((4-b64.length%4)%4));
 const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));if(bytes.length!==65||bytes[0]!==4)throw Error('Invalid push public key.');
 return bytes.buffer as ArrayBuffer;
}
async function serverStatus(room:string,sub:PushSubscription){const value=await api.events.pushStatus(room,sub.endpoint);if(typeof value.subscribed!=='boolean')throw Error('Server registration could not be verified.');return value.subscribed}
export async function inspectConnection(account:string,room:string):Promise<Connection>{
 const token=getToken();await access(account,room,token);
 const saved=owner(),perm=permission();
 if(saved&&(saved.account!==account||saved.room!==room))return {permission:perm,state:'different',message:'This review installation is linked to another account or club. Disconnect the original registration before enabling another.'};
 if(!('serviceWorker'in navigator)||!window.isSecureContext||perm==='unsupported')return {permission:perm,state:'install',message:'Secure browser push is not supported by this installation.'};
 const reg=await registration();
 if(!reg||!reg.pushManager)return {permission:perm,state:'install',message:'Prepare the clean workspace service worker first.'};
 const sub=await reg.pushManager.getSubscription();unchanged(token);
 if(!saved)return {permission:perm,state:sub?'unknown':'unbound',message:sub?'A browser subscription has no verified owner. It will not be reassigned.':'No account-bound review subscription.'};
 if(!sub||!saved.fingerprint||saved.fingerprint!==await fingerprint(sub.endpoint))return {permission:perm,state:'pending',message:'Local subscription ownership is incomplete. Disconnect before re-enrolling.'};
 const registered=await serverStatus(room,sub);unchanged(token);if(!same(owner(),saved))throw Error('Local ownership changed while checking.');
 if(saved.state==='registered'&&registered)return {permission:perm,state:'registered',message:'Browser and server registration verified. Actual device delivery has not been tested.'};
 return {permission:perm,state:'pending',message:'The previous enrolment was not fully verified. Disconnect before retrying.'};
}
export async function connectReviewPush(account:string,room:string){
 const token=getToken();await access(account,room,token);
 if(permission()!=='granted')throw Error('Grant notification permission using the separate browser permission control first.');
 const reg=await registration();if(!reg||!reg.pushManager)throw Error('Prepare this review installation first.');
 if(owner()||await reg.pushManager.getSubscription())throw Error('An existing or uncertain subscription must be disconnected first.');
 const key=serverKey((await api.vapidKey()).key);
 await access(account,room,token);
 if(owner()||await reg.pushManager.getSubscription())throw Error('Local subscription changed. Recheck before connecting.');
 let marker:Owner={account,room,fingerprint:null,state:'pending'};store(marker);
 const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 unchanged(token);if(!same(owner(),marker))throw Error('Local ownership changed. Do not attach the subscription to a different account.');
 marker={...marker,fingerprint:await fingerprint(sub.endpoint)};store(marker);
 const data=sub.toJSON();
 if(data.endpoint!==sub.endpoint||typeof data.keys?.p256dh!=='string'||!data.keys.p256dh||typeof data.keys.auth!=='string'||!data.keys.auth)throw Error('Browser subscription credentials could not be verified.');
 await access(account,room,token);if(!same(owner(),marker))throw Error('Original subscription owner changed.');
 const ack=await api.events.subscribe(room,data,account) as {ok?:boolean};
 unchanged(token);
 if(!ack?.ok||!await serverStatus(room,sub))throw Error('Server registration was not verified. Disconnect this attempt before retrying.');
 const current=await reg.pushManager.getSubscription();
 unchanged(token);if(!current||current.endpoint!==sub.endpoint||!same(owner(),marker))throw Error('Local subscription changed after enrolment.');
 store({...marker,state:'registered'});
}
export async function disconnectReviewPush(account:string,expectedRoom?:string){
 const saved=owner();if(!saved)return true;
 const token=getToken();unchanged(token);const me=await api.auth.me();unchanged(token);
 if(me.id!==account||saved.account!==account||expectedRoom&&saved.room!==expectedRoom)throw Error('This registration belongs to another account or club. Review its original account before disconnecting.');
 const reg=await registration();if(!reg||!reg.pushManager)throw Error('Original review worker is not available. Remove its notification subscription using your browser settings.');
 const sub=await reg.pushManager.getSubscription();
 if(!same(owner(),saved))throw Error('Local ownership changed. Refresh before disconnecting.');
 if(!sub){localStorage.removeItem(storageKey);return false}
 let serverRemoved=false;
 if(saved.fingerprint&&saved.fingerprint===await fingerprint(sub.endpoint)){
  try{await access(account,saved.room,token);const ack=await api.events.unsubscribe(saved.room,sub.endpoint) as {ok?:boolean};serverRemoved=!!ack?.ok&&!await serverStatus(saved.room,sub)}catch{/* Local provider disconnect still required. */}
 }
 unchanged(token);if(!same(owner(),saved))throw Error('Original subscription owner changed.');
 if(!await sub.unsubscribe()||await reg.pushManager.getSubscription())throw Error('Browser disconnect could not be verified. Use browser notification settings before retrying.');
 for(const n of await reg.getNotifications().catch(()=>[]))n.close();
 localStorage.removeItem(storageKey);return serverRemoved;
}
// Only remove registrations created by this review app. Original app and native
// notification subscriptions remain untouched.
export async function releaseReviewPushBeforeLogout(account:string){
 const saved=owner();if(!saved)return;
 const removed=await disconnectReviewPush(account);
 if(!removed)sessionStorage.setItem('pkr-clean-push-cleanup-warning','1');
}
