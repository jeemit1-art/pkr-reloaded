import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('V5 native Home uses real records and native presentation',()=>{
 const src=fs.readFileSync(new URL('../src/V5Home.tsx',import.meta.url),'utf8'),app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 for(const x of ['testID="v5-native-home"','Game night','Needs your attention','Coming up','Latest results','v5-table-art.png','personalLedger','verifyLive','onHistory(g.id)','onSession(g.id)'])assert(src.includes(x),x);
 assert(app.includes('<V5Home'));assert(app.includes('initialGameId={requestedResult}'));assert(app.includes('initialGameId={requestedGame}'));assert(!/from\s+['\"]react-native-webview['\"]|<WebView\b/.test(src),'Home must be genuine native presentation');
});

test('native account mirrors the approved five sections and retains real protected controls',()=>{
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 assert(app.includes('testID="v5-native-account"'));
 for(const label of ['Preferences','Security & devices','Notifications','Subscription','Privacy'])assert(app.includes("label:'"+label+"'"),label);
 assert(app.includes("openAccount('notifications')"));
 for(const component of ['<NotificationWorkspace','<MembershipWorkspace','<PrivacyWorkspace','onPress={linkGoogle}','chooseAppearance(v)','onPress:()=>void signOut()'])assert(app.includes(component),component);
});
