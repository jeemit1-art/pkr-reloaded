'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const png=p=>fs.readFileSync(path.join(root,p));
const icon=png('public/brand/pkr-powerplay-icon-v3-192.png');
const badge=png('public/brand/pkr-notification-badge-v1.png');
assert.equal(icon.readUInt32BE(16),192);
assert.equal(icon.readUInt32BE(20),192);
assert.equal(badge.readUInt32BE(16),96);
assert.equal(badge.readUInt32BE(20),96);
assert(read('public/brand/pkr-notification-badge-v1.svg').includes('fill="#FFFFFF"'));
assert(!read('public/brand/pkr-notification-badge-v1.svg').includes('fill="#0B0D14"'));
const ui=read('src/components/NotificationStyleTester.tsx'),css=read('src/components/notification-style.css');
assert(ui.includes('Show PKR in-app banner'));
assert(ui.includes('Test device appearance'));
assert(ui.includes('Send real push test'));
assert(ui.includes('role="status"'));
assert(ui.includes('pkr-notify-top-layer'));
assert(ui.includes('Still seeing an older PKR icon?'));
assert(ui.includes('reinstall PKR using Safari'));
assert(css.includes('radial-gradient('));
assert(css.includes('#C7FF3A'));
assert(css.includes('pkr-notify-icon-help'));
assert(ui.includes('onClick={showBanner}'));
assert(ui.includes('const timer=window.setTimeout'));
assert(ui.includes('showTestNotification()'));
assert(ui.includes('void onSendReal()'));
assert(!ui.includes('showBanner();\n    void onSendReal()'),'Real server push must not show a synthetic success banner');
for(const tone of ['blue','lime','coral'])assert(css.includes('pkr-notify-'+(tone==='blue'?'sample':tone==='lime'?'sample--lime':'sample--coral')));
assert(css.includes('env(safe-area-inset-top'));
assert(css.includes('2147483000'));
assert(css.includes('prefers-reduced-motion'));
const account=read('src/app/account/page.tsx');
assert(account.includes('<NotificationStyleTester canSendReal={Boolean(selected&&subscribed)}'));
assert(account.includes('realStatus={pushTestResult}'));
assert(ui.includes('data-testid="real-push-test-result"'));
assert(ui.includes('const [mounted,setMounted]'));
assert(!ui.includes("showBanner();\n    void onSendReal()"),'Do not simulate a real push');
assert(!account.includes('>Test notification</button>'),'No duplicate real push test outside the new lab');
const push=read('src/lib/push.ts');
assert(push.includes("icon:'/brand/pkr-powerplay-icon-v3-192.png'"));
assert(push.includes("showNotification('The night is on! · Test'"));
assert(push.includes('Your PKR game-night alerts are ready.'));
assert(!push.includes('Your device can display official PKR notifications.'));
assert(push.includes("badge:'/brand/pkr-notification-badge-v1.png'"));
const events={};
let presented=null;
const self={
 addEventListener:(name,handler)=>{events[name]=handler;},
 skipWaiting:()=>{},
 clients:{claim:()=>Promise.resolve()},
 registration:{showNotification:(title,options)=>{presented={title,options};return Promise.resolve()}}
};
vm.runInNewContext(read('public/sw.js'),{self,URL,clients:{},console});
assert.equal(typeof events.push,'function');
const promises=[];
events.push({
 data:{json:()=>({title:'PKR · Your seat is confirmed',body:'Open PKR for details.',data:{type:'rsvp_confirmed',eventId:'room-test',notificationId:'synthetic-1'}})},
 waitUntil:p=>promises.push(p)
});
assert(presented);
assert.equal(presented.title,'PKR · Your seat is confirmed');
assert.equal(presented.options.body,'Open PKR for details.');
assert.equal(presented.options.icon,'/brand/pkr-powerplay-icon-v3-192.png');
assert.equal(presented.options.badge,'/brand/pkr-notification-badge-v1.png');
assert.equal(presented.options.tag,'rsvp_confirmed:room-test:synthetic-1');
assert.equal(presented.options.renotify,true);
assert.equal(typeof events.notificationclick,'function');
assert.equal(events.fetch,undefined,'No new fetch caching or service worker interception');
assert.equal(promises.length,1);
const targets=Object.values(JSON.parse(read('public/manifest.json')).icons).map(v=>v.src);
assert(targets.includes('/brand/pkr-powerplay-icon-v3-r2-192.png'),'Installed app manifest must use the refreshed approved blue/citron icon');
assert(fs.existsSync(path.join(root,'public/brand/pkr-powerplay-icon-v3-192.png')),'Previously installed notification icons must still load');
console.log('PASS PKR notifications: Power Play device icon, monochrome badge, native push, top banner, safe-area preview, distinct real push testing');

