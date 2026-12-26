import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
const work=readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
const plan=readFileSync(new URL('../src/PlanningWorkspace.tsx',import.meta.url),'utf8');
// Source contracts: these supplement, not replace, native interaction and device tests.
test('native navigation uses the same five primary sections as web',()=>{
 assert.deepEqual([...app.matchAll(/\{id:'([^']+)',label:'[^']+',glyph:'[^']+'\}/g)].map(m=>m[1]),['home','games','players','results','payments']);
 assert.doesNotMatch(app,/screen==='(?:club|alerts)'|setScreen\('(?:club|alerts)'\)|id:'(?:club|alerts)'/);
});
test('Games keeps host session mounted while switching internal sections',()=>{
 for(const label of ['Sessions','RSVPs & Sharing','Calendar'])assert.ok(app.includes('text="'+label+'"'));
 assert.ok(app.includes("gameView==='sessions'?s.sectionBody:s.hiddenSection"));
 assert.equal((app.match(/<HostWorkspace\b/g)||[]).length,1);
});
test('directory and standings use separate views and queries',()=>{
 assert.ok(app.includes('section="players"')&&app.includes('section="standings"'));
 assert.ok(work.includes("showPlayers?getRoomDetail(room.id):Promise.resolve(null)"));
 assert.ok(work.includes("showStandings?getLeaders(room.id):Promise.resolve(null)"));
});
test('date polls and league seasons are assigned to their own sections',()=>{
 assert.ok(app.includes('section="games"')&&app.includes('section="results"'));
 assert.ok(plan.includes("section!=='results'&&<DatePolls")&&plan.includes("section!=='games'&&<LeagueSeasons"));
});
test('account, privacy, notifications and signout are discoverable outside the primary tabs',()=>{
 assert.ok(app.includes('accessibilityLabel="Account and notification settings"'));
 assert.ok(app.includes("screen==='account'||!room")&&app.includes('<PrivacyWorkspace')&&app.includes('<NotificationWorkspace'));
 assert.ok(app.includes("Sign out of PKR?"));
});
test('existing host membership actions still have role checks',()=>{
 assert.ok(app.includes("if(!isHost||!room)return;"));
 assert.ok(app.includes("if(!room||!isHost||inviteName.trim().length<2"));
});
