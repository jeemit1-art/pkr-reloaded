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
 const stmt=(sql,args=[])=>({bind(...a){return stmt(sql,a)},async first(){return db.prepare(sql).get(...args)||null},async all(){return {success:true,results:db.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}});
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
describe('unified invitation routes with actual migrated SQLite',()=>{
 it('keeps guest access game-only, enforces host and recipient, preserves cross-device RSVP identity',async()=>{
  const {db,env,req,issue}=fixture();try{
   env.PKR_INVITATIONS_V1='0';await req('/capabilities',null,undefined,503);env.PKR_INVITATIONS_V1='1';
   await req('/clubs/club','guest',{invitations:[]},403);
   const spec={scope:'game',game_id:'game',audience:'email',recipient_name:'Guest Player',email:'guest@example.invalid',request_id:'invite-1'};
   const invite=await issue(spec),retry=await issue(spec);expect(retry.url).toBe(invite.url);
   const p=await req('/preview/'+invite.token);expect(p.scope).toBe('game');expect(p.location).toBeUndefined();expect(p.email).toBeUndefined();
   await req('/claim/'+invite.token,'wrong',{},403);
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
   await req('/claim/'+invite.token,'guest',{});
   await req('/clubs/club/'+invite.invitation.id+'/decide','host',{user_id:'guest',approve:true});
   db.prepare("INSERT INTO game_rsvp_arrivals(game_id,options_json) VALUES(?,?) ON CONFLICT(game_id) DO UPDATE SET options_json=excluded.options_json").run('game',JSON.stringify({times:['19:00'],rsvp_deadline_hours:3}));
   await req('/games/game/rsvp','guest',{arrival_option:'19:00',seat_number:null},409);
   await req('/games/game/waitlist','member',{action:'join'},409);
   expect(db.prepare('SELECT count(*) AS n FROM game_rsvp_member_links').get().n).toBe(0);
   expect((await req('/games/game','guest')).planning.deadline_closed).toBe(true);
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
