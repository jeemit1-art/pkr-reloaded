import {Hono} from 'hono';
import type {Env} from '../types';
import {authMiddleware,requireEventRole,generateId} from '../middleware';
import {requiredRouteParam} from '../route-params';
import {coordinationReady} from '../host-feature-release';
export type MealChoice='standard'|'vegetarian'|'none';
const coordination=new Hono<{Bindings:Env}>();
const enabled=coordinationReady;
const unavailable=(c:any)=>c.json({error:'Club coordination is not enabled in this environment.',code:'CLUB_COORDINATION_NOT_READY'},503);
const failed=(c:any)=>c.json({error:'Club coordination could not be verified. Refresh before retrying.'},503);
type Announcement={id:string;event_id:string;title:string;message:string;created_at:number};
type Meal={id:string;event_id:string;scheduled_at:number;location:string|null;my_choice:MealChoice|null};
const plain=(v:unknown,min:number,max:number)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max&&!/[\u0000-\u001f<>]/.test(v)?v.trim():null;
export function announcementInput(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>;
 if(Object.keys(row).sort().join(',')!=='message,title')return null;
 const title=plain(row.title,3,80),message=plain(row.message,3,500);
 return title&&message?{title,message}:null;
}
export function mealInput(value:unknown):{choice:MealChoice|null;expected:MealChoice|null}|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>,options=new Set<unknown>([null,'standard','vegetarian','none']);
 if(Object.keys(row).sort().join(',')!=='choice,expected'||!options.has(row.choice)||!options.has(row.expected))return null;
 return {choice:row.choice as MealChoice|null,expected:row.expected as MealChoice|null};
}
async function approved(c:any,event:string,manager=false){
 if(!await requireEventRole(c,event,manager?'cohost':'member'))return false;
 return !!await c.env.DB.prepare("SELECT id FROM events WHERE id=? AND status='active'").bind(event).first();
}
coordination.get('/events/:id/coordination',authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('id')),member=c.get('userId');
 try{
  if(!await approved(c,event))return c.json({error:'Approved active club membership required'},403);
  const manager=await requireEventRole(c,event,'cohost');
  const [a,g]=await Promise.all([
   c.env.DB.prepare("SELECT id,event_id,title,message,created_at FROM pkr_club_announcements WHERE event_id=? AND withdrawn_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 50").bind(event).all<Announcement>(),
   c.env.DB.prepare("SELECT g.id,g.event_id,g.scheduled_at,g.location,m.choice AS my_choice FROM games g LEFT JOIN pkr_club_meal_choices m ON m.game_id=g.id AND m.event_id=g.event_id AND m.user_id=? WHERE g.event_id=? AND g.status IN ('scheduled','lobby') AND g.scheduled_at>=unixepoch() ORDER BY g.scheduled_at,g.id LIMIT 50").bind(member,event).all<Meal>(),
  ]);
  // One bounded aggregate query; ordinary members never request counts.
  const counts=manager?await c.env.DB.prepare("SELECT m.game_id,COUNT(CASE WHEN m.choice='standard' THEN 1 END) AS standard,COUNT(CASE WHEN m.choice='vegetarian' THEN 1 END) AS vegetarian,COUNT(CASE WHEN m.choice='none' THEN 1 END) AS none FROM pkr_club_meal_choices m JOIN event_members em ON em.event_id=m.event_id AND em.user_id=m.user_id JOIN games g ON g.id=m.game_id AND g.event_id=m.event_id WHERE m.event_id=? AND g.status IN ('scheduled','lobby') AND g.scheduled_at>=unixepoch() GROUP BY m.game_id").bind(event).all<{game_id:string;standard:number;vegetarian:number;none:number}>():null;
  const byGame=new Map(counts?.results.map(row=>[row.game_id,{standard:row.standard,vegetarian:row.vegetarian,none:row.none}])??[]);
  const meals=manager?g.results.map(game=>({...game,counts:byGame.get(game.id)??{standard:0,vegetarian:0,none:0}})):g.results;
  if(!await approved(c,event)||manager!==await requireEventRole(c,event,'cohost'))return c.json({error:'Club permissions changed. Refresh.'},403);
  c.header('Cache-Control','private, no-store');
  return c.json({event_id:event,member_id:member,manager,announcements:a.results,meals});
 }catch{return failed(c)}
});
coordination.post('/events/:id/coordination/announcements',authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('id')),member=c.get('userId');
 try{
  if(!await approved(c,event,true))return c.json({error:'Host or co-host permission required'},403);
  const data=announcementInput(await c.req.json().catch(()=>null));
  if(!data)return c.json({error:'Enter a short title and plain-text message'},400);
  const id=generateId(),result=await c.env.DB.prepare("INSERT OR IGNORE INTO pkr_club_announcements(id,event_id,title,message,created_by) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM event_members em JOIN events e ON e.id=em.event_id WHERE em.event_id=? AND em.user_id=? AND em.role IN ('host','cohost') AND e.status='active')").bind(id,event,data.title,data.message,member,event,member).run();
  if(result.meta.changes!==1)return c.json({error:'Announcement already exists or club access changed. Refresh.'},409);
  return c.json({ok:true,id},201);
 }catch{return failed(c)}
});
coordination.post('/events/:id/coordination/announcements/:announcementId/withdraw',authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('id')),member=c.get('userId'),id=requiredRouteParam(c.req.param('announcementId'));
 try{
  if(!await approved(c,event,true))return c.json({error:'Host or co-host permission required'},403);
  const result=await c.env.DB.prepare("UPDATE pkr_club_announcements SET withdrawn_at=unixepoch() WHERE id=? AND event_id=? AND withdrawn_at IS NULL AND EXISTS (SELECT 1 FROM event_members em JOIN events e ON e.id=em.event_id WHERE em.event_id=? AND em.user_id=? AND em.role IN ('host','cohost') AND e.status='active')").bind(id,event,event,member).run();
  if(result.meta.changes!==1)return c.json({error:'Announcement no longer available. Refresh.'},409);
  return c.json({ok:true,id});
 }catch{return failed(c)}
});
coordination.put('/events/:id/coordination/meals/:gameId',authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('id')),member=c.get('userId'),game=requiredRouteParam(c.req.param('gameId'));
 try{
  if(!await approved(c,event))return c.json({error:'Approved active club membership required'},403);
  const data=mealInput(await c.req.json().catch(()=>null));
  if(!data)return c.json({error:'Choose a meal option and confirm the previous selection'},400);
  const old=await c.env.DB.prepare("SELECT m.choice FROM pkr_club_meal_choices m WHERE m.event_id=? AND m.game_id=? AND m.user_id=?").bind(event,game,member).first<{choice:MealChoice}>();
  if((old?.choice??null)!==data.expected)return c.json({error:'Your saved choice changed. Refresh.'},409);
  if(data.choice===data.expected)return c.json({error:'Choose a different meal option'},400);
  let changed:number|undefined;
  if(data.choice===null){
   changed=(await c.env.DB.prepare("DELETE FROM pkr_club_meal_choices WHERE event_id=? AND game_id=? AND user_id=? AND choice=? AND EXISTS (SELECT 1 FROM games g JOIN events e ON e.id=g.event_id JOIN event_members em ON em.event_id=e.id WHERE g.id=? AND g.event_id=? AND em.user_id=? AND e.status='active' AND g.status IN ('scheduled','lobby') AND g.scheduled_at>=unixepoch())").bind(event,game,member,data.expected,game,event,member).run()).meta.changes;
  }else if(data.expected===null){
   changed=(await c.env.DB.prepare("INSERT OR IGNORE INTO pkr_club_meal_choices(game_id,event_id,user_id,choice) SELECT g.id,g.event_id,em.user_id,? FROM games g JOIN events e ON e.id=g.event_id JOIN event_members em ON em.event_id=e.id WHERE g.id=? AND g.event_id=? AND em.user_id=? AND e.status='active' AND g.status IN ('scheduled','lobby') AND g.scheduled_at>=unixepoch()").bind(data.choice,game,event,member).run()).meta.changes;
  }else{
   changed=(await c.env.DB.prepare("UPDATE pkr_club_meal_choices SET choice=?,updated_at=unixepoch() WHERE event_id=? AND game_id=? AND user_id=? AND choice=? AND EXISTS (SELECT 1 FROM games g JOIN events e ON e.id=g.event_id JOIN event_members em ON em.event_id=e.id WHERE g.id=? AND g.event_id=? AND em.user_id=? AND e.status='active' AND g.status IN ('scheduled','lobby') AND g.scheduled_at>=unixepoch())").bind(data.choice,event,game,member,data.expected,game,event,member).run()).meta.changes;
  }
  if(changed!==1)return c.json({error:'Meal choice or game changed. Refresh.'},409);
  return c.json({ok:true,game_id:game,choice:data.choice});
 }catch{return failed(c)}
});
export default coordination;
