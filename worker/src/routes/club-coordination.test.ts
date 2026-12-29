import {describe,it,expect,vi} from 'vitest';
vi.mock('../middleware',()=>({
 authMiddleware:async(c:any,next:any)=>{if(c.req.header('x-auth')==='no')return c.json({error:'Unauthorised'},401);c.set('userId','self');await next()},
 requireEventRole:async(c:any,_id:string,role:string)=>{const r=c.req.header('x-role')||'member';return r==='host'||r==='cohost'||r==='member'&&role==='member'},
 generateId:()=> 'announcement-a',
}));
import coordination,{announcementInput,mealInput} from './club-coordination';
const root='https://example.invalid/events/club-a/coordination';
function fixture(){
 const queries:{sql:string;args:unknown[]}[]=[],writes:{sql:string;args:unknown[]}[]=[];
 const env={PKR_ENV:'staging',PKR_CLUB_COORDINATION_V1:'1',DB:{prepare(sql:string){return {bind(...args:unknown[]){queries.push({sql,args});return {
 async first(){if(sql.startsWith('SELECT id FROM events'))return {id:'club-a'};if(sql.includes('COUNT(CASE'))return {standard:2,vegetarian:1,none:0};return null},
 async all(){return {results:sql.includes('COUNT(CASE')?[{game_id:'game-a',standard:2,vegetarian:1,none:0}]:sql.includes('FROM pkr_club_announcements')?[{id:'a',event_id:'club-a',title:'Club update',message:'Friday night',created_at:1}]:[{id:'game-a',event_id:'club-a',scheduled_at:2000000000,location:null,my_choice:null}]}},
 async run(){writes.push({sql,args});return {meta:{changes:args.includes('foreign-game')?0:1}}},
 }}}}}} as any;
 return {env,queries,writes};
}
const send=(method:string,data:unknown,role='member')=>({method,headers:{'content-type':'application/json','x-role':role},body:JSON.stringify(data)});
describe('private club coordination staging candidate',()=>{
 it('refuses production and disabled staging before database access',async()=>{for(const config of [{PKR_ENV:'production',PKR_CLUB_COORDINATION_V1:'1'},{PKR_ENV:'staging',PKR_CLUB_COORDINATION_V1:'0'}]){const f=fixture();Object.assign(f.env,config);expect((await coordination.request(root,{},f.env)).status).toBe(503);expect(f.queries).toEqual([])}});
 it('permits exact approved production club records without widening member rights',async()=>{const f=fixture();Object.assign(f.env,{PKR_ENV:'production',PKR_RELEASE_COMMIT:'a'.repeat(40),PKR_HOST_FEATURES_APPROVED_COMMIT:'a'.repeat(40)});expect((await coordination.request(root,{headers:{'x-role':'member'}},f.env)).status).toBe(200);expect((await coordination.request(root+'/announcements',send('POST',{title:'Update',message:'Friday'},'member'),f.env)).status).toBe(403);expect(f.writes).toEqual([]);f.env.PKR_HOST_FEATURES_APPROVED_COMMIT='b'.repeat(40);expect((await coordination.request(root,{},f.env)).status).toBe(503)});
 it('requires approved membership and manager permission',async()=>{const f=fixture();expect((await coordination.request(root,{headers:{'x-role':'none'}},f.env)).status).toBe(403);expect((await coordination.request(root+'/announcements',send('POST',{title:'Update',message:'Friday'}),f.env)).status).toBe(403);expect(f.writes).toEqual([])});
 it('publishes plain text through only the optional table',async()=>{const f=fixture();expect((await coordination.request(root+'/announcements',send('POST',{title:'Update',message:'Friday'},'host'),f.env)).status).toBe(201);expect(f.writes[0].sql).toContain('INSERT OR IGNORE INTO pkr_club_announcements');expect(f.writes[0].sql).toContain("em.role IN ('host','cohost')");expect(announcementInput({title:'Update',message:'<script>'})).toBeNull()});
 it('provides only own meal choice and manager-only totals',async()=>{for(const role of ['member','host']){const f=fixture(),res=await coordination.request(root,{headers:{'x-role':role}},f.env),data=await res.json() as any;expect(res.status).toBe(200);expect(res.headers.get('Cache-Control')).toBe('private, no-store');expect(data.meals[0].my_choice).toBeNull();expect('counts' in data.meals[0]).toBe(role==='host');expect(f.queries.some(q=>q.sql.includes('COUNT(CASE'))).toBe(role==='host')}});
 it('scopes meal updates to the current member and club game',async()=>{const f=fixture();expect((await coordination.request(root+'/meals/game-a',send('PUT',{choice:'standard',expected:null}),f.env)).status).toBe(200);expect(f.writes[0].sql).toContain("g.event_id=? AND em.user_id=?");expect(f.writes[0].args).toEqual(['standard','game-a','club-a','self']);expect((await coordination.request(root+'/meals/foreign-game',send('PUT',{choice:'standard',expected:null}),f.env)).status).toBe(409);expect((await coordination.request(root+'/meals/game-a',send('PUT',{choice:'none',expected:null,user_id:'other'}),f.env)).status).toBe(400);expect(mealInput({choice:'allergy',expected:null})).toBeNull()});
});
