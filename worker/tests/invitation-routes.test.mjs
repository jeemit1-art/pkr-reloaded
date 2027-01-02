import {describe,it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import router from '../src/routes/invitations.ts';
import {signJWT,verifyJWT} from '../src/jwt.ts';
import {safeInvitationReturn} from '../src/routes/auth.ts';
const secret='local-fixture-only-012345678901234567890123456789';
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 db.exec(readFileSync(new URL('../staging.schema.sql',import.meta.url),'utf8'));
 for(const name of ['20261025_staging_rsvp_board.sql','20261025_staging_phone_members.sql','20261031_rsvp_custom_choice.sql','20261126_club_planning.sql','20261227_invitation_system.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 for(const u of ['host','member','guest','other','wrong'])db.prepare('INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)').run(u,'google:'+u,u+'@example.invalid',u+' Player');
 db.exec("INSERT INTO events(id,name,host_id) VALUES('club','Example Club','host'),('otherclub','Other Club','other'); INSERT INTO event_members(event_id,user_id,role) VALUES('club','host','host'),('club','member','member'),('otherclub','other','host'); INSERT INTO games(id,event_id,scheduled_at,seats,location) VALUES('game','club',unixepoch()+7200,1,'Private location'),('othergame','otherclub',unixepoch()+7200,2,'Other private location'); UPDATE pkr_invitation_policy SET enabled=1;");
 const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async first(){return db.prepare(sql).get(...args)||null},async all(){return {success:true,results:db.prepare(sql).all(...args)}},async run(){if(/^(SELECT|WITH)\b/i.test(sql.trim()))return {success:true,results:db.prepare(sql).all(...args)};return {success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}});
 const kv=new Map();
 const env={DB:{prepare:stmt,batch:async ss=>{db.exec('BEGIN IMMEDIATE');try{const rs=[];for(const s of ss)rs.push(await s.run());db.exec('COMMIT');return rs}catch(e){db.exec('ROLLBACK');throw e}}},KV:{get:async k=>kv.get(k)||null,put:async(k,v)=>kv.set(k,v),delete:async k=>kv.delete(k)},JWT_SECRET:secret,PKR_CONTACT_KEY:secret,PKR_INVITATIONS_V1:'1',PKR_RSVP_V2:'1',PKR_ENV:'staging',FRONTEND_URL:'https://staging.mypkr.app'};
 const req=async(path,user,body,expected=200)=>{
  const token=user?await signJWT({sub:user,name:user+' Player',email:user+'@example.invalid'},secret):'';
  const response=await router.request('http://fixture.invalid/invitations/v1'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})},env);
  const data=await response.json();expect(response.status,JSON.stringify(data)).toBe(expected);return data;
 };
 const issue=async(spec)=>{const v=await req('/clubs/club','host',{invitations:[spec]},201);expect(v.results[0].ok,JSON.stringify(v)).toBe(true);return {...v.results[0],token:v.results[0].url.split('/').pop()}};
 return {db,env,req,issue};
}
// Immutable historical fixture, not a live game or money operation.
function historicalRecords(db,user,tag){
 const game='history-'+tag,transfer='balance-'+tag;
 db.prepare("INSERT INTO games(id,event_id,scheduled_at,status,location) VALUES(?,'club',unixepoch()-86400,'settled','Fictional historical session')").run(game);
 db.prepare("INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout,net,settled_at) VALUES(?,?,?,1,10000,7500,-2500,unixepoch()-86000)").run(game,user,'Historical player '+tag);
 db.prepare("INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout,net,settled_at) VALUES(?,'host','Original host',1,10000,12500,2500,unixepoch()-86000)").run(game);
 db.prepare("INSERT INTO settlement_transfers(id,game_id,from_user,to_user,from_name,to_name,amount,status) VALUES(?,?,?,'host',?,'Original host',2500,'owed')").run(transfer,game,user,'Historical player '+tag);
 return ()=>({
  membership:db.prepare("SELECT * FROM event_members WHERE event_id='club' AND user_id=?").get(user),
  games:db.prepare("SELECT * FROM games WHERE id=?").all(game),
  players:db.prepare("SELECT * FROM game_players WHERE game_id=? ORDER BY user_id").all(game),
  transfers:db.prepare("SELECT * FROM settlement_transfers WHERE game_id=? ORDER BY id").all(game)
 });
}

describe('unified invitation routes with actual migrated SQLite',()=>{
 it('keeps the reusable host QR out of every inbox and permits only reviewed, addressed account invitations by ID',async()=>{
  const {db,req,issue}=fixture();try{
   const root=await req('/clubs/club/quick-join','host',{action:'ensure'});expect(root.enabled).toBe(true);
   expect((await req('/my-invitations','host')).items).toHaveLength(0);
   await req('/my-invitations/'+root.id,'host',undefined,404);
   await req('/my-invitations/'+root.id,'host',{review:{viewer_id:'host',invitation_id:root.id}},404);
   const ordinary=await issue({scope:'game',game_id:'game',audience:'account',recipient_id:'member',request_id:'direct-inbox'}),id=ordinary.invitation.id;
   const inbox=await req('/my-invitations','member');expect(inbox.items).toMatchObject([{id,actionable:true,status:'not_requested'}]);expect(JSON.stringify(inbox)).not.toContain(ordinary.token);
   await req('/my-invitations/'+id,'wrong',undefined,404);
   await req('/my-invitations/'+id,'wrong',{review:{viewer_id:'wrong',invitation_id:id}},404);
   await req('/my-invitations/'+id,'member',{},409);
   await req('/my-invitations/'+id,'member',{review:{viewer_id:'wrong',invitation_id:id}},409);
   const review=await req('/my-invitations/'+id,'member');expect(review.invitation.id).toBe(id);expect(review.viewer_id).toBe('member');expect(review.status).toBe('not_requested');
   const body={review:{viewer_id:'member',invitation_id:id}};
   expect((await req('/my-invitations/'+id,'member',body)).status).toBe('accepted');
   expect((await req('/my-invitations/'+id,'member',body)).status).toBe('accepted');
   expect((await req('/my-invitations','member')).items).toMatchObject([{id,status:'accepted',actionable:false}]);
   const email=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'direct-email-rejected'});
   await req('/my-invitations/'+email.invitation.id,'guest',undefined,404);
   expect((await req('/clubs/club/quick-join','host')).url).toBe(root.url);
   expect(db.prepare("SELECT role FROM event_members WHERE event_id='club' AND user_id='host'").get().role).toBe('host');
   expect(db.prepare('SELECT count(*) AS n FROM settlement_transfers').get().n).toBe(0);
  }finally{db.close()}
 });
 it('keeps guest access game-only, enforces host and recipient, preserves cross-device RSVP identity',async()=>{
  const {db,env,req,issue}=fixture();try{
   env.PKR_INVITATIONS_V1='0';await req('/capabilities',null,undefined,503);env.PKR_INVITATIONS_V1='1';
   await req('/clubs/club','guest',{invitations:[]},403);
   const spec={scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'invite-1'};
   const invite=await issue(spec),retry=await issue(spec);expect(retry.url).toBe(invite.url);
   const p=await req('/preview/'+invite.token);expect(p.scope).toBe('game');expect(p.location).toBeUndefined();expect(p.email).toBeUndefined();
   await req('/claim/'+invite.token,'wrong',{review:{viewer_id:'wrong',invitation_id:invite.invitation.id}},403);
   await req('/claim/'+invite.token,'wrong',undefined,403);
   const before=await req('/claim/'+invite.token,'guest');expect(before.viewer_id).toBe('guest');expect(before.existing_access.club_access).toBe(false);
   await req('/claim/'+invite.token,'guest',{review:{viewer_id:'wrong',invitation_id:invite.invitation.id}},409);
   expect((await req('/claim/'+invite.token,'guest',{review:{viewer_id:'guest',invitation_id:invite.invitation.id}})).status).toBe('pending');
   await req('/games/game','guest',undefined,404);
   await req('/clubs/club/'+invite.invitation.id+'/decide','other',{user_id:'guest',approve:true},403);
   await req('/clubs/club/'+invite.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   const accepted=await req('/claim/'+invite.token,'guest');expect(accepted.access).toMatchObject({club_access:false,game_access:true,destination:'game'});
   expect(await req('/my-games','guest')).toMatchObject({viewer_id:'guest',games:[{id:'game',location:'Private location'}]});
   await req('/games/othergame','guest',undefined,404);
   await req('/clubs/club','guest',undefined,403);
   const game=await req('/games/game','guest');expect(game.game.location).toBe('Private location');expect(game.club_access).toBe(false);
   await req('/games/game/rsvp','guest',{arrival_option:'19:00',seat_number:null});
   await req('/games/game/rsvp','guest',{arrival_option:'19:00',seat_number:1});
   expect(db.prepare("SELECT count(*) AS n FROM game_rsvp_member_links WHERE user_id='guest'").get().n).toBe(1);
   await req('/games/game/rsvp','member',{arrival_option:'19:00',seat_number:null},409);
   await req('/games/game/waitlist','member',{action:'join'});
   await req('/games/game/revoke-access','host',{user_id:'guest'});
   expect((await req('/my-games','guest')).games).toHaveLength(0);
   await req('/games/game','guest',undefined,404);
   expect(db.prepare("SELECT status FROM game_waitlist WHERE user_id='member'").get().status).toBe('offered');
   expect(db.prepare('SELECT count(*) AS n FROM settlement_transfers').get().n).toBe(0);
  }finally{db.close()}
 });
 it('recognises an existing account and retains host-only invitation decisions',async()=>{
  const {db,req,issue}=fixture();try{
   db.exec("INSERT INTO event_members(event_id,user_id,role) VALUES('club','wrong','cohost')");
   await req('/clubs/club','wrong',{invitations:[]},403);
   const i=await issue({scope:'club',audience:'account',recipient_id:'member',request_id:'original-account'});
   const before=await req('/claim/'+i.token,'member');expect(before.existing_access).toMatchObject({club_access:true,role:'member'});
   const body={review:{viewer_id:'member',invitation_id:i.invitation.id}};
   expect((await req('/claim/'+i.token,'member',body)).status).toBe('accepted');
   expect((await req('/claim/'+i.token,'member',body)).status).toBe('accepted');
   expect(db.prepare("SELECT count(*) AS n FROM users").get().n).toBe(5);
   expect(db.prepare("SELECT role FROM event_members WHERE event_id='club' AND user_id='member'").get().role).toBe('member');
  }finally{db.close()}
 });
 it('binds phone approval to the original device; retries and recovery retain a single account',async()=>{
  const {db,req,issue}=fixture();try{
   const spec={scope:'game',game_id:'game',audience:'phone',recipient_name:'New Player',phone:'+61412345678',request_id:'phone-one'};
   const i=await issue(spec),device='a'.repeat(64),body={device_claim:device,display_name:'New Player',confirm:'USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT'};
   await req('/phone/'+i.token+'/request',null,body,202);
   await req('/phone/'+i.token+'/request',null,{...body,device_claim:'b'.repeat(64)},409);
   await req('/phone/'+i.token+'/complete',null,{device_claim:device},202);
   await req('/clubs/club/'+i.invitation.id+'/phone-decision','host',{approve:true,confirm:'HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY'});
   const result=await req('/phone/'+i.token+'/complete',null,{device_claim:device});
   const user=await verifyJWT(result.token,secret);expect(user.sub).toBeTruthy();expect(result.account_id).toBe(user.sub);expect(result.access.club_access).toBe(false);
   const again=await req('/phone/'+i.token+'/complete',null,{device_claim:device});
   expect((await verifyJWT(again.token,secret)).sub).toBe(user.sub);
   const recover=await issue({...spec,scope:'club',game_id:null,request_id:'phone-recover'});
   const next='c'.repeat(64);await req('/phone/'+recover.token+'/request',null,{...body,device_claim:next},202);
   await req('/clubs/club/'+recover.invitation.id+'/phone-decision','host',{approve:true,confirm:'HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY'});
   const recovered=await req('/phone/'+recover.token+'/complete',null,{device_claim:next});
   expect((await verifyJWT(recovered.token,secret)).sub).toBe(user.sub);expect(recovered.access.club_access).toBe(true);
   expect(db.prepare("SELECT count(*) AS n FROM users WHERE google_sub LIKE 'approval:%'").get().n).toBe(1);
  }finally{db.close()}
 });
 it('enforces the same cutoff for invitation RSVPs and waitlist joins',async()=>{
  const {db,req,issue}=fixture();try{
   const invite=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'deadline-invite'});
   await req('/claim/'+invite.token,'guest',{review:{viewer_id:'guest',invitation_id:invite.invitation.id}});
   await req('/clubs/club/'+invite.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   db.prepare("INSERT INTO game_rsvp_arrivals(game_id,options_json) VALUES(?,?) ON CONFLICT(game_id) DO UPDATE SET options_json=excluded.options_json").run('game',JSON.stringify({times:['19:00'],rsvp_deadline_hours:3}));
   await req('/games/game/rsvp','guest',{arrival_option:'19:00',seat_number:null},409);
   await req('/games/game/waitlist','member',{action:'join'},409);
   expect(db.prepare('SELECT count(*) AS n FROM game_rsvp_member_links').get().n).toBe(0);
   expect((await req('/games/game','guest')).planning.deadline_closed).toBe(true);
  }finally{db.close()}
 });
 it('I03 all three invitation scopes grant exactly the requested access to fresh accounts',async()=>{
  const {db,req,issue}=fixture();try{
   for(const scope of ['club','game','both']){
    const user='fresh-'+scope,email=user+'@example.invalid';
    db.prepare('INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)').run(user,'google:'+user,email,'Fresh '+scope);
    const inv=await issue({scope,...(scope==='club'?{}:{game_id:'game'}),audience:'email',recipient_name:'Fresh '+scope,email,request_id:'scope-'+scope,expires_hours:24}),id=inv.invitation.id;
    expect(inv.invitation).toMatchObject({event_id:'club',scope,game_id:scope==='club'?null:'game',role:'member',state:'active'});
    expect(await req('/preview/'+inv.token)).toMatchObject({club:'Example Club',scope,state:'active',max_uses:1,accepted:0});
    const review={review:{viewer_id:user,invitation_id:id}};
    expect((await req('/claim/'+inv.token,user,review)).status).toBe('pending');
    expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id=?").get(user).n).toBe(0);
    await req('/games/game',user,undefined,404);
    await req('/clubs/club/'+id+'/decide','host',{user_id:user,approve:true});
    expect((await req('/claim/'+inv.token,user)).access).toMatchObject({event_id:'club',club_access:scope!=='game',game_access:scope!=='club',destination:scope==='club'?'club':'game',role:scope==='game'?'guest':'member'});
    expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id=?").get(user).n).toBe(scope==='game'?0:1);
    expect(db.prepare("SELECT count(*) AS n FROM pkr_game_invite_access WHERE game_id='game' AND user_id=? AND revoked_at IS NULL").get(user).n).toBe(scope==='game'?1:0);
    expect((await req('/claim/'+inv.token,user,review)).status).toBe('accepted');
    await req('/games/othergame',user,undefined,404);
    console.log('PASS I03 exact saved scope and new-account isolation',scope);
   }
  }finally{db.close()}
 });
 it('I04 expiry, revoked and exhausted links cannot grant another access or restore a share',async()=>{
  const {db,req,issue}=fixture();try{
   const spec={scope:'game',game_id:'game',audience:'group',max_uses:1,expires_hours:1};
   const expired=await issue({...spec,request_id:'boundary-expiry'}),eid=expired.invitation.id,ep='/clubs/club/'+eid;
   db.prepare('UPDATE pkr_invitations SET expires_at=unixepoch()+20 WHERE id=?').run(eid);
   const before=await req('/preview/'+expired.token);expect(before.state).toBe('active');expect(before.remaining_seconds).toBeGreaterThan(0);expect(before.remaining_seconds).toBeLessThanOrEqual(20);
   expect(before.expires_at).toBeGreaterThan(before.checked_at);await req(ep+'/share','host',{});
   db.prepare('UPDATE pkr_invitations SET expires_at=unixepoch() WHERE id=?').run(eid);
   for(let n=0;n<2;n++){expect(await req('/preview/'+expired.token)).toMatchObject({state:'expired',remaining_seconds:0});await req(ep+'/share','host',{},404);await req(ep+'/resend','host',{},404);await req('/claim/'+expired.token,'guest',{review:{viewer_id:'guest',invitation_id:eid}},404);}
   const revoked=await issue({...spec,request_id:'boundary-revoked'}),rid=revoked.invitation.id,rp='/clubs/club/'+rid;
   await req(rp+'/revoke','host',{});expect((await req('/preview/'+revoked.token)).state).toBe('revoked');
   await req(rp+'/share','host',{},404);await req(rp+'/resend','host',{},404);await req('/claim/'+revoked.token,'guest',{review:{viewer_id:'guest',invitation_id:rid}},404);
   const full=await issue({...spec,request_id:'boundary-exhausted'}),fid=full.invitation.id,fp='/clubs/club/'+fid;
   for(const user of ['guest','wrong'])await req('/claim/'+full.token,user,{review:{viewer_id:user,invitation_id:fid}});
   await req(fp+'/decide','host',{user_id:'guest',approve:true});expect(await req('/preview/'+full.token)).toMatchObject({state:'accepted',accepted:1,max_uses:1});
   await req(fp+'/decide','host',{user_id:'wrong',approve:true},409);await req(fp+'/resend','host',{},404);await req(fp+'/share','host',{},404);await req('/games/game','wrong',undefined,404);
   expect(db.prepare("SELECT count(*) AS n FROM pkr_invitation_claims WHERE invitation_id=? AND status='accepted'").get(fid).n).toBe(1);
   expect(db.prepare("SELECT share_count AS n FROM pkr_invitations WHERE id=?").get(eid).n).toBe(1);
   console.log('PASS I04 before and exact expiry, revoked and exhausted saved links');
  }finally{db.close()}
 });
 it('I05/I06 chronological timeline follows saved evidence without inferring delivery or acceptance from previews',async()=>{
  const {db,req,issue}=fixture();try{
   const inv=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'evidence-timeline'}),id=inv.invitation.id,p='/clubs/club/'+id;
   await req('/preview/'+inv.token);await req('/claim/'+inv.token,'guest');
   let h=await req(p+'/history','host');expect(h.events.map(e=>e.kind)).toEqual(['created']);expect(h.actions).toEqual([]);expect(h.warnings.join(' ')).toMatch(/does not establish delivery or acceptance/);
   await req(p+'/history','member',undefined,403);await req(p+'/history','other',undefined,403);await req('/clubs/otherclub/'+id+'/history','other',undefined,404);
   expect(await req(p+'/share','host',{})).toMatchObject({ok:true,delivery:'share_initiated_not_delivered'});
   expect((await req('/claim/'+inv.token,'guest',{review:{viewer_id:'guest',invitation_id:id}})).status).toBe('pending');
   h=await req(p+'/history','host');expect(h.events.map(e=>e.kind)).toEqual(['created','share_initiated','requested']);expect(h.actions).toMatchObject([{identity:'account:guest',action:'await_host'}]);expect(h.accepted).toBe(0);
   await req(p+'/decide','host',{user_id:'guest',approve:true});h=await req(p+'/history','host');
   expect(h.events.map(e=>e.kind)).toEqual(['created','share_initiated','requested','approved','accepted']);expect(h.events.map(e=>e.actor_id)).toEqual(['host','host','guest','host','host']);
   expect(h.events.map(e=>e.actor_name)).toEqual(['host Player','host Player','guest Player','host Player','host Player']);expect(h.events.map(e=>e.at)).toEqual(h.events.map(e=>e.at).sort((a,b)=>a-b));expect(h.actions).toMatchObject([{identity:'account:guest',action:'complete'}]);expect(h.accepted).toBe(1);
   const stored=db.prepare("SELECT created_at,decided_at,decided_by,status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id='guest'").get(id);expect(h.events.find(e=>e.kind==='requested').at).toBe(stored.created_at);expect(h.events.find(e=>e.kind==='approved').at).toBe(stored.decided_at);expect(stored.status).toBe('accepted');expect((await req('/my-invitations','guest')).items).toMatchObject([{id,status:'accepted'}]);
   db.prepare("DELETE FROM pkr_invitation_activity WHERE invitation_id=? AND action='share_initiated'").run(id);const missing=await req(p+'/history','host');expect(missing.events.map(e=>e.kind)).not.toContain('share_initiated');expect(missing.warnings.join(' ')).toMatch(/Missing share times or actors are unknown/);
   console.log('PASS I05/I06 saved chronology, actor evidence, preview not acceptance, share not delivery');
  }finally{db.close()}
 });
 it('I07 interrupted phone approval resumes on original device with exactly one membership',async()=>{
  const {db,req,issue}=fixture();try{
   const inv=await issue({scope:'club',audience:'phone',recipient_name:'Returning fixture',phone:'+61412345679',request_id:'resume-phone'}),id=inv.invitation.id,p='/clubs/club/'+id,device='d'.repeat(64);
   await req('/phone/'+inv.token+'/request',null,{device_claim:device,display_name:'Returning fixture',confirm:'USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT'},202);
   const prior=db.prepare('SELECT account_id FROM pkr_invitation_phone_claims WHERE invitation_id=?').get(id).account_id;
   await req(p+'/phone-decision','host',{approve:true,confirm:'HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY'});
   let h=await req(p+'/history','host');expect(h.actions).toMatchObject([{identity:'phone:'+prior,action:'resume_phone'}]);expect(h.accepted).toBe(0);expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id=?").get(prior).n).toBe(0);
   await req('/phone/'+inv.token+'/complete',null,{device_claim:'e'.repeat(64)},404);
   await req('/phone/'+inv.token+'/complete',null,{device_claim:device}); // discard acknowledgement
   const saved=await req('/phone/'+inv.token+'/complete',null,{device_claim:device});expect(saved.account_id).toBe(prior);expect((await verifyJWT(saved.token,secret)).sub).toBe(prior);expect(saved.access.club_access).toBe(true);
   expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id=?").get(prior).n).toBe(1);expect(db.prepare('SELECT count(*) AS n FROM users WHERE id=?').get(prior).n).toBe(1);
   h=await req(p+'/history','host');expect(h.actions).toMatchObject([{identity:'phone:'+prior,action:'complete'}]);expect(h.actions).toHaveLength(1);expect(h.events.map(e=>e.kind)).toEqual(['created','requested','approved','completed']);expect(h.accepted).toBe(1);
   console.log('PASS I07 interrupted completion, original device and identity, one membership');
  }finally{db.close()}
 });
 it('I08 resend preserves the original ID and concurrent confirmed replacements create one successor',async()=>{
  const {db,req,issue}=fixture();try{
   const original=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'replace-original'}),id=original.invitation.id,p='/clubs/club/'+id;
   const resend=await req(p+'/resend','host',{});expect(resend.invitation.id).toBe(id);expect(resend.url).toBe(original.url);expect(db.prepare('SELECT count(*) AS n FROM pkr_invitations').get().n).toBe(1);expect(db.prepare('SELECT share_count AS n FROM pkr_invitations WHERE id=?').get(id).n).toBe(0);
   await req(p+'/reissue','host',{request_id:'unconfirmed'},400);expect((await req('/preview/'+original.token)).state).toBe('active');
   const confirm='REPLACE_UNUSED_INVITATION';const [a,b]=await Promise.all([req(p+'/reissue','host',{request_id:'replace-a',confirm}),req(p+'/reissue','host',{request_id:'replace-b',confirm})]);
   expect(a.invitation.id).toBe(b.invitation.id);expect(a.url).toBe(b.url);expect(a.invitation.id).not.toBe(id);
   const retry=await req(p+'/reissue','host',{request_id:'replace-c',confirm});expect(retry.url).toBe(a.url);expect(db.prepare('SELECT count(*) AS n FROM pkr_invitations').get().n).toBe(2);
   expect((await req('/preview/'+original.token)).state).toBe('revoked');await req(p+'/resend','host',{},404);expect((await req(p+'/history','host')).events.map(e=>e.kind)).toEqual(['created','revoked']);
   const replacement=a.url.split('/').pop(),newId=a.invitation.id;expect((await req('/preview/'+replacement)).state).toBe('active');
   await req('/claim/'+replacement,'guest',{review:{viewer_id:'guest',invitation_id:newId}});await req('/clubs/club/'+newId+'/decide','host',{user_id:'guest',approve:true});
   await req('/clubs/club/'+newId+'/reissue','host',{request_id:'replace-accepted',confirm},409);expect(db.prepare('SELECT count(*) AS n FROM pkr_invitations').get().n).toBe(2);
   console.log('PASS I08 original resend, explicit replacement, concurrent deduplication');
  }finally{db.close()}
 });
 it('I09 an existing member and wrong signed-in account cannot move historical identity, games or balances',async()=>{
  const {db,req,issue}=fixture();try{
   const history=historicalRecords(db,'member','member'),before=history();
   db.prepare("UPDATE users SET name=(SELECT name FROM users WHERE id='member'),email=(SELECT email FROM users WHERE id='member') WHERE id='wrong'").run();
   const i=await issue({scope:'club',audience:'account',recipient_id:'member',request_id:'historical-existing-account'}),id=i.invitation.id;
   const review={review:{viewer_id:'member',invitation_id:id}};
   const original=await req('/claim/'+i.token,'member');expect(original.viewer_id).toBe('member');expect(original.existing_access).toMatchObject({club_access:true,role:'member'});
   await req('/claim/'+i.token,'wrong',undefined,403);await req('/claim/'+i.token,'wrong',{review:{viewer_id:'wrong',invitation_id:id}},403);
   await req('/claim/'+i.token,'wrong',review,409);
   for(let n=0;n<3;n++){const saved=await req('/claim/'+i.token,'member',review);expect(saved).toMatchObject({viewer_id:'member',status:'accepted',access:{club_access:true,role:'member'}});expect(history()).toEqual(before);}
   expect(db.prepare("SELECT count(*) AS n FROM pkr_invitation_claims WHERE invitation_id=?").get(id).n).toBe(1);
   expect(db.prepare("SELECT count(*) AS n FROM users").get().n).toBe(5);
   expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id='wrong'").get().n).toBe(0);
   console.log('PASS I09 existing and wrong account with identical name/email; repeat claim leaves original history and balance unchanged');
  }finally{db.close()}
 });
 it('I10 returning phone-only account retains exact historical records and does not merge a lookalike',async()=>{
  const {db,req,issue}=fixture();try{
   const spec={scope:'club',audience:'phone',recipient_name:'Returning phone player',phone:'+61412345670',request_id:'historical-phone-original'};
   const first=await issue(spec),body={device_claim:'a'.repeat(64),display_name:spec.recipient_name,confirm:'USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT'};
   const approve={approve:true,confirm:'HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY'};
   await req('/phone/'+first.token+'/request',null,body,202);
   await req('/clubs/club/'+first.invitation.id+'/phone-decision','host',approve);
   const joined=await req('/phone/'+first.token+'/complete',null,{device_claim:body.device_claim}),user=joined.account_id;
   expect((await verifyJWT(joined.token,secret)).sub).toBe(user);
   const history=historicalRecords(db,user,'phone'),before=history();
   db.prepare("INSERT INTO users(id,google_sub,email,name) VALUES('lookalike','google:lookalike','',?)").run(spec.recipient_name);
   const recovery=await issue({...spec,request_id:'historical-phone-recovery'}),device='b'.repeat(64);
   expect(recovery.invitation.recipient_id).toBe(user);
   await req('/phone/'+recovery.token+'/request',null,{...body,device_claim:device},202);
   expect(db.prepare('SELECT account_id,recovery,status FROM pkr_invitation_phone_claims WHERE invitation_id=?').get(recovery.invitation.id)).toMatchObject({account_id:user,recovery:1,status:'pending'});
   await req('/phone/'+recovery.token+'/complete',null,{device_claim:device},202);
   await req('/clubs/club/'+recovery.invitation.id+'/phone-decision','member',approve,403);
   await req('/clubs/club/'+recovery.invitation.id+'/phone-decision','host',approve);
   await req('/phone/'+recovery.token+'/complete',null,{device_claim:'c'.repeat(64)},404);
   const recovered=await req('/phone/'+recovery.token+'/complete',null,{device_claim:device});expect(recovered.account_id).toBe(user);expect((await verifyJWT(recovered.token,secret)).sub).toBe(user);expect(recovered.access.club_access).toBe(true);
   expect(history()).toEqual(before);
   expect(db.prepare("SELECT count(*) AS n FROM users WHERE google_sub LIKE 'approval:%'").get().n).toBe(1);
   expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE user_id='lookalike'").get().n).toBe(0);
   expect(db.prepare("SELECT count(*) AS n FROM settlement_transfers WHERE from_user='lookalike' OR to_user='lookalike'").get().n).toBe(0);
   // A separately approved phone number with the same display name is a new identity.
   const other=await issue({...spec,phone:'+61412345671',request_id:'different-phone-same-name'}),otherDevice='d'.repeat(64);
   expect(other.invitation.recipient_id).toBeNull();
   await req('/phone/'+other.token+'/request',null,{...body,device_claim:otherDevice},202);
   await req('/clubs/club/'+other.invitation.id+'/phone-decision','host',approve);
   const separate=await req('/phone/'+other.token+'/complete',null,{device_claim:otherDevice});expect(separate.account_id).not.toBe(user);expect(separate.account_id).not.toBe('lookalike');expect(history()).toEqual(before);
   console.log('PASS I10 new-device host-approved recovery preserves exact old user ID, game rows and balances; same name/email is not a merge');
  }finally{db.close()}
 });
 it('I14 guest-only inbox returns actual personal waitlist offer and current game changes, then removes revoked access',async()=>{
  const {db,req,issue}=fixture();try{
   const i=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'guest-current-updates'});
   await req('/claim/'+i.token,'guest',{review:{viewer_id:'guest',invitation_id:i.invitation.id}});
   await req('/clubs/club/'+i.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   // Fill the only seat, join as the guest, and free the seat through actual RSVP routes.
   await req('/games/game/rsvp','member',{arrival_option:'19:00',seat_number:1});
   const queued=await req('/games/game/waitlist','guest',{action:'join'});expect(queued.waitlist.status).toBe('waiting');
   await req('/games/game/rsvp','member',{arrival_option:'not-coming',seat_number:null});
   const offer=db.prepare("SELECT status,expires_at FROM game_waitlist WHERE game_id='game' AND user_id='guest'").get();expect(offer.status).toBe('offered');expect(offer.expires_at).toBeGreaterThan(Math.floor(Date.now()/1000));
   const changed=Math.floor(Date.now()/1000)+10800;db.prepare("UPDATE games SET scheduled_at=?,location=? WHERE id='game'").run(changed,'Changed fictional venue');
   const inbox=await req('/my-games','guest');expect(inbox.viewer_id).toBe('guest');expect(inbox.games).toHaveLength(1);expect(inbox.games[0]).toMatchObject({id:'game',event_id:'club',scheduled_at:changed,location:'Changed fictional venue',status:'scheduled',waitlist_status:'offered',waitlist_expires_at:offer.expires_at});
   expect(Object.keys(inbox.games[0]).sort()).toEqual(['id','event_id','scheduled_at','location','status','club','waitlist_status','waitlist_expires_at','checked_at'].sort());
   expect((await req('/my-games','wrong')).games).toEqual([]);await req('/clubs/club','guest',undefined,403);await req('/games/othergame','guest',undefined,404);
   expect((await req('/games/game','guest')).waitlist).toMatchObject(offer);
   await req('/games/game/revoke-access','host',{user_id:'guest'});
   expect((await req('/my-games','guest')).games).toEqual([]);await req('/games/game','guest',undefined,404);await req('/games/game/waitlist','guest',{action:'join'},404);
   expect(db.prepare("SELECT status FROM game_waitlist WHERE game_id='game' AND user_id='guest'").get().status).toBe('withdrawn');
   expect(db.prepare("SELECT count(*) AS n FROM event_members WHERE event_id='club' AND user_id='guest'").get().n).toBe(0);
   console.log('PASS I14 real waitlist offer, changed venue/time, exact authorised guest inbox and revoked-access isolation');
  }finally{db.close()}
 });

 it('D03 received direct invitations and approved claims remain independently scoped',async()=>{
  const {db,req,issue}=fixture();try{
   const direct=await issue({scope:'game',game_id:'game',audience:'account',recipient_id:'member',request_id:'dashboard-direct'});
   const guest=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'dashboard-guest'});
   await req('/claim/'+guest.token,'guest',{review:{viewer_id:'guest',invitation_id:guest.invitation.id}});
   const inbox=await req('/my-invitations','member');expect(inbox).toMatchObject({viewer_id:'member',complete:true,items:[{id:direct.invitation.id,status:'not_requested',link_state:'active'}]});
   expect(JSON.stringify(inbox)).not.toContain(direct.token);expect((await req('/my-invitations','wrong')).items).toEqual([]);
   await req('/clubs/club/'+guest.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   expect((await req('/my-invitations','member')).items[0].status).toBe('not_requested');
   await req('/claim/'+direct.token,'member',{review:{viewer_id:'member',invitation_id:direct.invitation.id}});
   expect((await req('/my-invitations','member')).items[0].status).toBe('accepted');
   expect((await req('/my-invitations','guest')).items[0].status).toBe('accepted');
   console.log('PASS D03 direct received account invitation and separate host approval, actual readback');
  }finally{db.close()}
 });
 it('D02 D04 D05 D07 real account RSVP snapshot, mixed roster, reserved seats, waitlist and access isolation',async()=>{
  const {db,req,issue}=fixture();try{
   db.exec("UPDATE games SET seats=2 WHERE id='game'; INSERT INTO event_members(event_id,user_id,role) VALUES('club','wrong','member'),('club','other','cohost');");
   const guest=await issue({scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'dashboard-attendance'});
   await req('/claim/'+guest.token,'guest',{review:{viewer_id:'guest',invitation_id:guest.invitation.id}});
   await req('/clubs/club/'+guest.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   await req('/games/game/rsvp','member',{arrival_option:'19:00',seat_number:1});
   await req('/games/game/rsvp','host',{arrival_option:'maybe',seat_number:null});
   await req('/games/game/rsvp','guest',{arrival_option:'not-coming',seat_number:null});
   db.exec("INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins) VALUES('game','host','host Player',2,1)");
   await req('/games/game/rsvp','other',{arrival_option:'19:00',seat_number:null},409);
   await req('/games/game/waitlist','other',{action:'join'});
   const before=db.prepare('SELECT * FROM game_waitlist ORDER BY user_id').all();
   const h=await req('/clubs/club/home-attendance','host');expect(h).toMatchObject({event_id:'club',viewer_id:'host',role:'host',complete:true});
   expect(h.games).toHaveLength(1);
   expect(h.games[0]).toMatchObject({id:'game',answer:{status:'maybe'},assigned_seat:2,registered:true,available:0,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}});
   expect((await req('/clubs/club/home-attendance','member')).games[0]).toMatchObject({answer:{status:'yes',choice:'19:00',seat_number:1}});
   expect((await req('/clubs/club/home-attendance','wrong')).games[0].answer).toBeNull();
   expect((await req('/clubs/club/home-attendance','other')).games[0]).toMatchObject({waitlist:{status:'waiting'}});
   expect(db.prepare('SELECT * FROM game_waitlist ORDER BY user_id').all()).toEqual(before);
   await req('/clubs/otherclub/home-attendance','member',undefined,403);
   await req('/clubs/club/home-attendance','guest',undefined,403);
   db.exec("UPDATE games SET status='cancelled' WHERE id='game'");
   expect((await req('/clubs/club/home-attendance','member')).games).toEqual([]);
   expect(db.prepare('SELECT count(*) AS n FROM settlement_transfers').get().n).toBe(0);
   console.log('PASS D07 five distinct account response groups including guest, two reserved seats, no writes from Home read');
  }finally{db.close()}
 });

 it('supports Unicode account names and rejects external OAuth return destinations',async()=>{
  const token=await signJWT({sub:'player',email:'',name:'李 明'},secret);
  expect((await verifyJWT(token,secret)).name).toBe('李 明');
  const path='/invitations/accept/'+'a'.repeat(64);
  expect(safeInvitationReturn(path)).toBe(path);
  for(const bad of ['https://other.invalid','//other.invalid','/\\other.invalid','/invitations/accept/not-a-token'])expect(safeInvitationReturn(bad)).toBeFalsy();
 });
});
