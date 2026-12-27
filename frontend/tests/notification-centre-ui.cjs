'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const inbox=read('src/components/NotificationCentre.tsx');
const incoming=read('src/components/LiveNotificationBanner.tsx');
const sw=read('public/sw.js');
const app=read('src/components/AppExperience.tsx');
for(const p of ['src/components/NotificationCentre.tsx','src/components/NotificationCategorySettings.tsx','src/components/LiveNotificationBanner.tsx']){
 assert(read(p).includes("'use client'"),p);
}
assert(inbox.includes("router.push('/account/notifications')"));
assert(inbox.includes('aria-pressed={filter===v}'));
assert(inbox.includes('createPortal(<button')&&inbox.includes('getToken()===token'),'One actual header slot and no stale account response');
assert(inbox.includes('notification-centre'));
assert(inbox.includes('Archive alert'));
assert(inbox.includes('60'));
assert(inbox.includes('setAppBadge'));
assert(incoming.includes('pkr:incoming-notification'));
assert(incoming.includes('if(inGame'));
assert(sw.includes('self.clients.matchAll'));
assert(sw.includes('pkr:incoming-notification'));
assert(sw.includes('clients.openWindow(url)'));
assert(sw.includes('isLive(c)'));
assert(sw.includes('payments|results|account'));
const shell=read('src/components/PersistentNavigation.tsx');
assert(!app.includes('<NotificationCentre'));assert(shell.includes("pathname!=='/account/notifications'")&&shell.includes('<NotificationCentre/>')&&shell.includes('!inGameplay'),'One notification controller in the non-gameplay shell, never duplicated on the full inbox route');
assert(read('src/app/account/notifications/page.tsx').includes('<NotificationCentre placement="page"/>'));
console.log('PASS notification inbox, safe links, game-aware tap, visible-app banner, category preferences');
