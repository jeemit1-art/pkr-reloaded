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
