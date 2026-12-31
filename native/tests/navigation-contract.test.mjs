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
 const sections=app.match(/<V5SectionTabs<GameView> label="Games sections"[^\n]*options=\{\(\[(.*?)\] as /s);
 assert(sections,'Approved Games section navigation must render');
 assert.deepEqual([...sections[1].matchAll(/\{id:'([^']+)',label:'([^']+)'\}/g)].map(m=>[m[1],m[2]]),[['sessions','Overview'],['rsvps','RSVPs'],['calendar','Calendar'],['tools','Hosting tools'],['history','History']]);
 assert(app.includes('onChange={setGameView}'),'All sections use the actual Games state controller');
 assert(app.includes("o.id!=='tools'||canManage"),'Hosting tools are role restricted');
 assert(app.includes("gameView==='tools'&&canManage")&&app.includes('<NativePlanningTools'),'Hosting tools mount the native controls');
 assert(app.includes("gameView==='history'&&<ResultsWorkspace"),'History opens the real saved-result controller');
 assert(app.includes('View game history')&&app.includes("setGameView('history')"),'Game history remains directly accessible');
 assert.ok(app.includes("gameView==='sessions'||(gameView==='tools'&&!canManage)?s.sectionBody:s.hiddenSection"));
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
 assert.ok(app.includes("if(!isHost||!room||!me||currentSnapshot.requestError)return;const key=scope;"));
 assert.ok(app.includes("requireScope(key);try{await reviewApproval(room.id,me.id,request,approve,()=>scopeRef.current===key&&!signingOut.current)"),"Approval must retain verified actor, club and current session scope");
 assert.ok(app.includes("a.rooms.find(r=>r.id===id)?.role==='host'?getApprovalQueue(id,a.person.id)"),"Only the host reads the approval queue");
 assert.ok(app.includes("if(!room||!isHost||inviteName.trim().length<2"));
});
