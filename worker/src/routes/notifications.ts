import {Hono} from 'hono';
import type {Env} from '../types';
import {authMiddleware,requireEventRole} from '../middleware';
import {notificationCentreEnabled,readDeliveryPolicy,type NotificationCategory} from '../notification-centre';
import {readDeliveryReport} from '../notification-diagnostics';

const notifications=new Hono<{Bindings:Env;Variables:{userId:string}}>();
const categories=['game','rsvp','results','payment','host'] as const;
function ready(c:any){return notificationCentreEnabled(c.env);}
notifications.use('*',authMiddleware);
notifications.get('/',async c=>{
 if(!ready(c))return c.json({items:[],unread:0,available:false});
 const userId=c.get('userId');
 const event=c.req.query('event_id')||'';
 if(event&&!await requireEventRole(c as any,event,'member'))return c.json({error:'Membership required'},403);
 const query=event
   ?'SELECT id,event_id,category,kind,title,body,target,read_at,actioned_at,created_at FROM pkr_notification_items WHERE user_id=? AND event_id=? AND EXISTS(SELECT 1 FROM event_members em WHERE em.event_id=pkr_notification_items.event_id AND em.user_id=?) ORDER BY created_at DESC LIMIT 100'
   :'SELECT id,event_id,category,kind,title,body,target,read_at,actioned_at,created_at FROM pkr_notification_items WHERE user_id=? AND EXISTS(SELECT 1 FROM event_members em WHERE em.event_id=pkr_notification_items.event_id AND em.user_id=?) ORDER BY created_at DESC LIMIT 100';
 const items=await c.env.DB.prepare(query).bind(...(event?[userId,event,userId]:[userId,userId])).all();
 const unread=await c.env.DB.prepare('SELECT COUNT(*) as n FROM pkr_notification_items WHERE user_id=? AND read_at IS NULL AND EXISTS (SELECT 1 FROM event_members em WHERE em.event_id=pkr_notification_items.event_id AND em.user_id=?)').bind(userId,userId).first<{n:number}>();
 c.header('Cache-Control','private,no-store');
 return c.json({items:items.results,unread:unread?.n||0,available:true});
});
notifications.patch('/:id',async c=>{
 if(!ready(c))return c.json({error:'Notification inbox not enabled'},503);
 const body=await c.req.json().catch(()=>({})) as {action?:unknown};
 if(body.action!=='read'&&body.action!=='actioned')return c.json({error:'Invalid action'},400);
 const key=body.action==='read'?'read_at':'actioned_at';
 const now=Math.floor(Date.now()/1000);
 await c.env.DB.prepare('UPDATE pkr_notification_items SET '+key+'=COALESCE('+key+',?),read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?')
  .bind(now,now,c.req.param('id'),c.get('userId')).run();
 c.header('Cache-Control','private,no-store');
 return c.json({ok:true});
});
// The user's own policy is readable by current members. Diagnostics are
// restricted to the club owner, matching push-registration reporting.
notifications.get('/delivery-policy',async c=>{
 const event=c.req.query('event_id')||'';
 if(!event||!await requireEventRole(c as any,event,'member'))return c.json({error:'Membership required'},403);
 c.header('Cache-Control','private,no-store');
 return c.json(await readDeliveryPolicy(c.env,event,c.get('userId')));
});
notifications.get('/delivery-report',async c=>{
 const event=c.req.query('event_id')||'';
 if(!event||!await requireEventRole(c as any,event,'host'))return c.json({error:'Only the room host can view notification diagnostics'},403);
 c.header('Cache-Control','private,no-store');
 return c.json(await readDeliveryReport(c.env,event));
});
notifications.get('/preferences',async c=>{
 if(!ready(c))return c.json({available:false,preferences:[]});
 const event=c.req.query('event_id')||'';
 if(!event||!await requireEventRole(c as any,event,'member'))return c.json({error:'Membership required'},403);
 const rows=await c.env.DB.prepare('SELECT category,enabled FROM pkr_notification_preferences WHERE event_id=? AND user_id=?')
  .bind(event,c.get('userId')).all<{category:string;enabled:number}>();
 return c.json({available:true,preferences:categories.map(category=>({category,enabled:rows.results.find(r=>r.category===category)?.enabled!==0}))});
});
notifications.get('/quiet-hours',async c=>{
 if(!ready(c))return c.json({available:false,quiet:null});
 const event=c.req.query('event_id')||'';
 if(!event||!await requireEventRole(c as any,event,'member'))return c.json({error:'Membership required'},403);
 const row=await c.env.DB.prepare('SELECT start_hour,end_hour,timezone FROM pkr_notification_quiet_hours WHERE event_id=? AND user_id=?')
   .bind(event,c.get('userId')).first();
 return c.json({available:true,quiet:row||null});
});
notifications.put('/quiet-hours',async c=>{
 if(!ready(c))return c.json({error:'Notification preferences not enabled'},503);
 const b=await c.req.json().catch(()=>({})) as {event_id?:unknown;start_hour?:unknown;end_hour?:unknown;timezone?:unknown;enabled?:unknown};
 if(typeof b.event_id!=='string'||typeof b.enabled!=='boolean')return c.json({error:'Invalid quiet-hours settings'},400);
 if(!await requireEventRole(c as any,b.event_id,'member'))return c.json({error:'Membership required'},403);
 if(!b.enabled){
   await c.env.DB.prepare('DELETE FROM pkr_notification_quiet_hours WHERE user_id=? AND event_id=?')
     .bind(c.get('userId'),b.event_id).run();
   return c.json({ok:true});
 }
 if(!Number.isInteger(b.start_hour)||!Number.isInteger(b.end_hour)||
   Number(b.start_hour)<0||Number(b.start_hour)>23||
   Number(b.end_hour)<0||Number(b.end_hour)>23||
   b.start_hour===b.end_hour||typeof b.timezone!=='string'||b.timezone.length>90)
   return c.json({error:'Enter a valid quiet window and timezone'},400);
 try{new Intl.DateTimeFormat('en-AU',{timeZone:b.timezone});}
 catch{return c.json({error:'Invalid timezone'},400);}
 await c.env.DB.prepare('INSERT INTO pkr_notification_quiet_hours(user_id,event_id,start_hour,end_hour,timezone) VALUES(?,?,?,?,?) ON CONFLICT(user_id,event_id) DO UPDATE SET start_hour=excluded.start_hour,end_hour=excluded.end_hour,timezone=excluded.timezone')
   .bind(c.get('userId'),b.event_id,b.start_hour,b.end_hour,b.timezone).run();
 return c.json({ok:true});
});
notifications.put('/preferences',async c=>{
 if(!ready(c))return c.json({error:'Notification preferences not enabled'},503);
 const body=await c.req.json().catch(()=>({})) as {event_id?:unknown;category?:unknown;enabled?:unknown};
 if(typeof body.event_id!=='string'||typeof body.category!=='string'||
   !categories.includes(body.category as NotificationCategory)||typeof body.enabled!=='boolean')
   return c.json({error:'Invalid preference'},400);
 if(!await requireEventRole(c as any,body.event_id,'member'))return c.json({error:'Membership required'},403);
 await c.env.DB.prepare('INSERT INTO pkr_notification_preferences(user_id,event_id,category,enabled) VALUES(?,?,?,?) ON CONFLICT(user_id,event_id,category) DO UPDATE SET enabled=excluded.enabled')
   .bind(c.get('userId'),body.event_id,body.category,body.enabled?1:0).run();
 return c.json({ok:true});
});
export default notifications;
