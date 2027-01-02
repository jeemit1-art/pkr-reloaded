import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('V5 native Home uses real records and native presentation',()=>{
 const src=fs.readFileSync(new URL('../src/V5Home.tsx',import.meta.url),'utf8'),app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 for(const x of ['testID="v5-native-home"','Game night','Needs your attention','Coming up','Recent games','Check availability','onAvailability','reference-table-art.png','reference-hero-background.png','personalLedger','verifyLive','onHistory(g.id)','onSession(g.id)'])assert(src.includes(x),x);
 assert(app.includes('<V5Home'));assert(app.includes('initialGameId={requestedResult}'));assert(app.includes('initialGameId={requestedGame}'));assert(!/from\s+['\"]react-native-webview['\"]|<WebView\b/.test(src),'Home must be genuine native presentation');
});

test('native account mirrors the approved seven sections and retains real protected controls',()=>{
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 const account=fs.readFileSync(new URL('../src/NativeAccount.tsx',import.meta.url),'utf8');
 assert(account.includes('testID="v5-native-account"')&&app.includes('<AccountLayout')&&app.includes('<AccountRecordSummary'));
 for(const label of ['My profile','Appearance','Security & devices','Notifications','Subscription','Privacy & support','Club settings'])assert(account.includes("label:'"+label+"'"),label);
 assert(app.includes('detailsOnly')&&app.includes('initialProfileTab')&&app.includes("openAccount('inbox')"));
 assert(app.includes('putDashboardLayout')&&account.includes('personalGamesForPeriod')&&account.includes('personalLedger'));
 assert(app.includes("openAccount('notifications')"));
 for(const component of ['<NotificationWorkspace','<MembershipWorkspace','<PrivacyWorkspace','onPress={linkGoogle}','chooseAppearance(v)','onPress:()=>void signOut()'])assert(app.includes(component),component);
});

test('native V5 polar table fits every real supported seat without intersections',()=>{
 const source=fs.readFileSync(new URL('../src/HostWorkspace.tsx',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('export function v5NativeTableGeometry('),source.indexOf('\nfunction SeatMap(')).replace('export function','function').replace('viewport:number,count:number','viewport,count');
 const geometry=new Function(code+';return v5NativeTableGeometry')();
 for(const width of [240,280,320,390,768,1024,1440])for(let count=2;count<=15;count++){
  const g=geometry(width,count);
  assert(g.canvasWidth>=width);
  assert.equal(g.angles.length,count);
  const seats=g.angles.map(a=>({x:g.canvasWidth*(.5+.39*Math.cos(a)),y:g.canvasHeight*(.5+.35*Math.sin(a))}));
  for(let i=0;i<seats.length;i++){
   const a=seats[i];assert(a.x-g.cardWidth/2>=0&&a.x+g.cardWidth/2<=g.canvasWidth&&a.y-g.cardHeight/2>=0&&a.y+g.cardHeight/2<=g.canvasHeight);
   for(let j=i+1;j<seats.length;j++)assert(Math.abs(a.x-seats[j].x)>=g.cardWidth+5||Math.abs(a.y-seats[j].y)>=g.cardHeight+5,'seat intersection '+width+' '+count);
  }
 }
 assert(source.includes('testID="v5-native-seat-map"')&&source.includes('All saved player and seat records'));
});

test('native reference workspaces keep real controls, sections, and Brisbane calendar',()=>{
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),src=fs.readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
 for(const x of ['label="Games sections"','label="Players sections"','label="Results sections"','presentation="history"','presentation="overview"','<HostWorkspace','<V5Calendar','<ClubWorkspace','<PaymentsWorkspace','void decide(r,true)','void invite()','void saveResponse()'])assert(app.includes(x),x);
 for(const x of ['testID="v5-native-calendar"','testID="v5-native-payments"','testID="v5-native-directory"','testID="v5-native-standings"','personalLedger(records,roomId,memberId)','verifyPaymentUpdate','<MemberCard','verifyDetail(d,roomId,detailId)'])assert(src.includes(x),x);
 const code=src.slice(src.indexOf('export function v5CalendarDate('),src.indexOf('export function V5Calendar(')).replaceAll('export function','function').replace('epoch:number','epoch').replace('type:string','type').replace('year:number,month:number','year,month');
 const cal=new Function(code+';return {v5CalendarDate,v5CalendarCells}')();
 for(let year=2024;year<=2032;year++)for(let month=0;month<12;month++){const cells=cal.v5CalendarCells(year,month);assert.equal(cells.length%7,0);assert.equal(cells.filter(x=>x!==null).length,new Date(Date.UTC(year,month+1,0)).getUTCDate());assert.equal(cells.indexOf(1),(new Date(Date.UTC(year,month,1)).getUTCDay()+6)%7)}
 assert.deepEqual(cal.v5CalendarDate(Date.parse('2026-12-31T14:00:00Z')/1000),{year:2027,month:0,day:1});
});

test('native profile binds reference sections to verified player records and restricts settlements to own identity',()=>{
 const src=fs.readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8'),profile=fs.readFileSync(new URL('../src/MemberCard.tsx',import.meta.url),'utf8');
 for(const marker of ['testID="v5-native-profile"','label="Player profile sections"',"label:'Overview'","label:'Game history'","label:'Financials'","label:'Settlements'",'identity.viewerId===memberId','personalResult(r.value,roomId,game.id,selection.refs.get(game.id))','verifyDetail(d,roomId,detailId)','sumRecords','Monthly statement','Back to Players','Back to Results'])assert(src.includes(marker),marker);
 assert(profile.includes('viewerId:viewer')&&profile.includes('sameProfile(saved,current)'));
 assert(profile.includes('cleanProfile(draft,member.id,manager)')&&profile.includes('putProfile(room.id,next)')&&profile.includes('sameProfileFields(next,reply.profile)')&&profile.includes('sameProfileFields(next,current)')&&profile.includes('current.updated_at<=saved.updated_at'));
 assert(profile.indexOf('cleanProfile(draft,member.id,manager)')<profile.indexOf('putProfile(room.id,next)'),'Save must use reviewed, normalised profile values');
 const review=fs.readFileSync(new URL('../src/TournamentWorkspace.tsx',import.meta.url),'utf8'),clock=fs.readFileSync(new URL('../src/OfflineClock.tsx',import.meta.url),'utf8');
 assert(review.includes('testID="v5-native-tournament-review"')&&review.includes('verifyTournamentReview')&&review.includes('finaliseReviewed'));
 assert(clock.includes('testID="v5-native-tournament-clock"')&&clock.includes('stamp(p.remaining)')&&clock.includes('assertIndependentWritable'));
});

test('native reference profile periods, chart, tablet shell and management destinations use existing controllers',()=>{
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),work=fs.readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
 for(const marker of ['testID="v5-native-sidebar"','windowWidth>800','windowWidth>=1600?238:windowWidth>1100?218:190','{navigationItems}','<V5ClubPayments','onReviewGame={id=>goGames(\'sessions\',id)}'])assert(app.includes(marker),marker);
 for(const marker of ['personalGamesForPeriod(self[0],memberId,games,roomId,period,Date.now(),range)','testID="v5-native-performance"','testID="v5-native-club-payments"','verifiedManagerLedger(ledger,roomId,memberId,fresh)','getRoomDetail(roomId)','verifyPaymentUpdate'])assert(work.includes(marker),marker);
 assert.equal((app.match(/<HostWorkspace\b/g)||[]).length,1);
});

test('native club management binds the existing host-only payment-status API with exact receipt verification',()=>{
 const source=fs.readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8'),api=fs.readFileSync(new URL('../src/api.ts',import.meta.url),'utf8');
 for(const marker of ['getMe(),getRoomDetail(roomId)','managerPaidCandidate(expected,ledger,roomId,memberId,roster)','recordManagerPaid(current.game.id,current.transfer.id,reason.trim(),paymentReview(expected.game,expected.transfer))','verifyManagerPaid(current,response,saved,roomId,memberId,fresh)','Review administrative correction','accessibilityLabel="Correction reason"','e instanceof UnconfirmedWrite','canRecordManagerPaid(row)&&!own'])assert(source.includes(marker),marker);
 assert(api.includes("+'/status',{method:'PUT',body:{status:'paid',reason,review},retry:false}"));
});

test('shared club layout changes normal native Home and uses confirmed server settings',()=>{
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),home=fs.readFileSync(new URL('../src/V5Home.tsx',import.meta.url),'utf8');
 assert(app.includes("screen==='home'||showAccount&&accountView==='club'"));
 const save=app.slice(app.indexOf(' async function changeClubLayout(){'),app.indexOf('\n const isHost='));
 const contract=fs.readFileSync(new URL('../src/shared-layout-choice.ts',import.meta.url),'utf8');
 assert(save.includes('await getDashboardLayout(roomId)')&&save.includes('return putDashboardLayout(roomId,next)'));
 assert(save.includes('saveVerifiedSharedLayout(read,')&&save.includes('roomId,proposal.base,proposal.next,active'));
 assert(save.includes('await check();if(active())')&&save.includes('setClubLayout({scope:key,layout:saved})'));
 assert(contract.includes('verifiedSharedLayout(await read(),roomId)')&&contract.includes('if(result!==next)')&&contract.includes('const result=verifiedSharedLayout(after,roomId)'));
 assert(app.includes('label="Save shared layout"')&&app.includes('label="Cancel preview"')&&app.includes('<NativeSharedLayoutPreview'));
 assert(app.includes('getOfflineScope()!==device'));
 assert(app.includes('label="View dashboard"')&&app.includes("room.role!=='host'"));
 assert(home.includes("command=p.clubLayout!=='live'")&&!home.includes("command=full&&"));
 assert(home.indexOf('testID="shared-layout-game"')<home.indexOf('{command&&summary}'));
 assert(home.indexOf('{command&&summary}')<home.indexOf('testID="shared-layout-records"'));
 assert(home.indexOf('{!command&&summary}')>home.indexOf('testID="shared-layout-records"'));
});
