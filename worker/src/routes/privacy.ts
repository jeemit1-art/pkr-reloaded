import {Hono} from 'hono';
import type {Env} from '../types';
import {authMiddleware,generateId} from '../middleware';
const privacy=new Hono<{Bindings:Env}>();
const query="SELECT id,status,requested_at,updated_at FROM pkr_account_deletion_requests WHERE user_id=? ORDER BY requested_at DESC,id DESC LIMIT 1";
privacy.get('/account/deletion',authMiddleware,async c=>{
 try{
  const row=await c.env.DB.prepare(query).bind(c.get('userId')).first();
  c.header('Cache-Control','private, no-store');
  return c.json({request:row||null});
 }catch{return c.json({error:'Account privacy service is temporarily unavailable.'},503);}
});
privacy.post('/account/deletion',authMiddleware,async c=>{
 const input=await c.req.json().catch(()=>null) as {confirm?:unknown}|null;
 if(input?.confirm!=='DELETE MY ACCOUNT')return c.json({error:'Confirm that you are requesting deletion of your own account.'},400);
 const actor=c.get('userId');
 try{
  await c.env.DB.prepare(`
   INSERT INTO pkr_account_deletion_requests(id,user_id,status)
   SELECT ?,id,'requested' FROM users WHERE id=?
   ON CONFLICT(user_id) WHERE status IN ('requested','processing') DO NOTHING
  `).bind(generateId(),actor).run();
  const row=await c.env.DB.prepare(query).bind(actor).first<{id:string;status:string}>();
  if(!row||!['requested','processing'].includes(row.status))return c.json({error:'No active account deletion request was confirmed.'},409);
  c.header('Cache-Control','private, no-store');
  return c.json({request:row,note:'Deletion requested. This is not confirmation that the account or its data has been deleted.'},202);
 }catch{return c.json({error:'Deletion request was not confirmed. Refresh its status before retrying.'},503);}
});
export default privacy;
