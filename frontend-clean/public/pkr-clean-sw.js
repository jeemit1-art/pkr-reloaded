/* Isolated clean review application. No CacheStorage, background sync, API
   interception, credential storage, or active-game handling. */
'use strict';
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
const cleanEntry=path=>path==='/'||path==='/install'||path==='/mobile-login';
const offline='<!doctype html><html lang="en-AU"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>PKR — Connection required</title><style>html{color-scheme:dark;background:#0b0f17;color:#f1f4f8;font:16px system-ui}main{max-width:420px;margin:15vh auto;padding:24px}a{color:#b8e7c8;display:inline-block;padding:12px 0}</style><main><h1>Connection required</h1><p>PKR needs an internet connection to verify your account and saved records. No cached private data is available. Reconnect before making changes.</p><a href="/">Reconnect to PKR</a></main></html>';
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.mode!=='navigate'||request.method!=='GET')return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin||!cleanEntry(url.pathname)||url.search)return;
 event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(offline,{status:503,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})));
});
// Payload text, tokens and destinations are never copied to notifications or
// client messages. A tap opens a fresh authorised inbox instead of gameplay.
self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('PKR update',{body:'Open PKR to review your private alerts.',icon:'/pkr-icon-v3-r2-192.png',tag:'pkr-clean-private-alert',data:{kind:'open-inbox'}})));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 if(event.action==='dismiss')return;
 event.waitUntil(self.clients.openWindow(new URL('/?alerts=1',self.location.origin).href));
});
