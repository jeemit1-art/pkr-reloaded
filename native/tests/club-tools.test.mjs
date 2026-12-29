import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attendance,unpackProfile,sameProfile} from '../src/club-tools.ts';
import {makeDraft,draftState,readDraft,recoverSeats,seatSnapshot} from '../src/cash-drafts.ts';
import {playSnapshot,clockText} from '../src/live-play.ts';
import {verifyLive} from '../src/host-records.ts';
const p={seat_number:1,user_id:'p',display_name:'Test player',game_id:'g',revision:1,buy_ins:1,buy_in_total:5000,cashout:null,net:null};
const game={id:'g',event_id:'club',seats:9,scheduled_at:12345,players:[p],status:'active',format:'cash',results_token:'private'};
test('offline recovery is scoped to the device session, has a time limit and omits names and links',()=>{
 const raw=seatSnapshot(game,'host','digest',100);
 assert.ok(!raw.includes('Test player')&&!raw.includes('private'));
 const saved=recoverSeats(raw,'digest',110);
 verifyLive(saved.game,'club','g');
 const d=makeDraft(saved.owner,saved.game,saved.game.players[0],[1,5000,0]);
 assert.equal(draftState(d,game),'ready');
 assert.throws(()=>recoverSeats(raw,'other',110));assert.throws(()=>recoverSeats(raw,'digest',43200100));
 for(const change of [{historical_import:true},{status:'settled'},{format:'tournament'}])assert.throws(()=>seatSnapshot({...game,...change},'host','digest'));
});
test('draft reconciliation blocks revision conflicts, changed seats, users and cross-club recovery',()=>{
 const d=makeDraft('host',game,p,[1,5000,0]),raw=JSON.stringify(d);
 assert.deepEqual(readDraft(raw,'host',game,1),d);
 for(const patch of [{revision:2},{user_id:'other'},{cashout:5},{seat_number:2},{buy_ins:2}])
  assert.equal(draftState(d,{...game,players:[{...p,...patch}]}),'conflict');
 assert.equal(draftState(d,{...game,players:[{...p,cashout:0,revision:2}]}),'matched');
 for(const [who,g,n] of [['member',game,1],['host',game,2],['host',{...game,event_id:'other'},1]])assert.throws(()=>readDraft(raw,who,g,n));
 for(const after of [[1,5000,null],[0,0,10],[1,0,null],[1,100.01,0]])assert.throws(()=>makeDraft('host',game,p,after));
});
test('RSVP summaries only contain aggregate counts and a member link',()=>{
 const b={game:{id:'g',status:'lobby'},event:{id:'club',name:'Night'},guests:['yes','maybe','no'].map((status,i)=>({id:String(i),display_name:'Confidential',status}))};
 const text=attendance(b,'club','g','Friday','https://example.invalid');
 assert.match(text,/1 coming · 1 maybe · 1 declined/);assert.doesNotMatch(text,/Confidential/);
 assert.throws(()=>attendance(b,'club','other','Fri',''));
 assert.throws(()=>attendance({...b,guests:[...b.guests,b.guests[0]]},'club','g','Fri',''));
});
test('profiles use membership IDs and detect concurrent changes',()=>{
 const profile=unpackProfile([],'person');
 assert.equal(unpackProfile([profile],'person'),profile);
 assert.throws(()=>unpackProfile([profile,profile],'person'));
 assert.equal(sameProfile(profile,{...profile,screen_name:'new'}),false);
 assert.equal(sameProfile(profile,{...profile,updated_at:1}),false);
});
test('live observations reject foreign and duplicate active hands and freeze paused breaks',()=>{
 const h={game_id:'g',actions:[],board:[],pot_chips:0,hand_no:1};
 const tour={state:{game_id:'g',status:'paused',current_level:2,paused_elapsed:10},levels:[{level_num:2,is_break:1,duration_secs:120}]};
 assert.equal(playSnapshot('g',[h],tour).hand,h);
 assert.equal(clockText(tour,12340000),'Stage 2 · Break · paused · 1:50');
 assert.throws(()=>playSnapshot('g',[h,h],null));
 assert.throws(()=>playSnapshot('other',[h],null));
 assert.throws(()=>playSnapshot('other',[],tour));
});
test('partially applied combined drafts can be reviewed without silently overwriting newer revisions',()=>{
 const d=makeDraft('host',game,p,[2,9000,0]);
 for(const update of [{buy_ins:2,buy_in_total:9000},{cashout:0}]){
  assert.equal(draftState(d,{...game,players:[{...p,...update,revision:2}]}),'partial');
  assert.equal(draftState(d,{...game,players:[{...p,...update,revision:3}]}),'conflict');
 }
});
