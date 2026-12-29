import {describe,it,expect,vi} from 'vitest';
vi.mock('../middleware',()=>({authMiddleware:async(c:any,next:any)=>{c.set('userId','host');await next()},requireEventRole:async(c:any,_id:string,_role:string)=>['host','cohost'].includes(c.req.header('x-role')||'')})); 
import advanced,{finishingRoster,settlementReference} from './tournament-advanced';
const root='https://example.invalid/events/e/games/g/advanced-tournament';
function fixture(status='scheduled',tournament='setup'){
 const writes:{sql:string;args:unknown[]}[]=[],queries:string[]=[];
 const game={id:'g',event_id:'e',status,host_id:'host',tournament_status:tournament,results_token:null},roster=[{user_id:'a',display_name:'Alpha',seat_number:1,buy_ins:1,buy_in_total:5000,cashout:null,net:null,settled_at:null},{user_id:'b',display_name:'Beta',seat_number:2,buy_ins:1,buy_in_total:5000,cashout:null,net:null,settled_at:null}];
 const env={PKR_ENV:'staging',PKR_TOURNAMENT_ADVANCED_V1:'1',DB:{prepare(sql:string){queries.push(sql);return {bind(...args:unknown[]){return {async first(){if(sql.includes('FROM games g JOIN events'))return game;return null},async all(){return {results:sql.includes('FROM game_players WHERE')?roster:[]}},async run(){writes.push({sql,args});return {meta:{changes:1}}}}}}}}} as any;return {env,writes,queries};
}
const send=(command:unknown,revision=0,role='host')=>({method:'PUT',headers:{'content-type':'application/json','x-role':role},body:JSON.stringify({expected_revision:revision,command})});
describe('optional advanced tournament routes',()=>{
 it('refuses production, disabled flag and non-managers without writes',async()=>{const f=fixture();f.env.PKR_ENV='production';expect((await advanced.request(root,{headers:{'x-role':'host'}},f.env)).status).toBe(503);expect(f.queries).toEqual([]);f.env.PKR_ENV='staging';expect((await advanced.request(root,{headers:{'x-role':'member'}},f.env)).status).toBe(403);expect(f.writes).toEqual([])});
 it('permits exact approved production host reads, never non-manager reads',async()=>{const f=fixture();Object.assign(f.env,{PKR_ENV:'production',PKR_RELEASE_COMMIT:'a'.repeat(40),PKR_HOST_FEATURES_APPROVED_COMMIT:'a'.repeat(40)});expect((await advanced.request(root,{headers:{'x-role':'host'}},f.env)).status).toBe(200);expect((await advanced.request(root,{headers:{'x-role':'member'}},f.env)).status).toBe(403);expect(f.writes).toEqual([]);f.env.PKR_HOST_FEATURES_APPROVED_COMMIT='b'.repeat(40);expect((await advanced.request(root,{headers:{'x-role':'host'}},f.env)).status).toBe(503)});
 it('persists a reviewed settings snapshot only with exact membership and revision predicates',async()=>{const f=fixture();const settings={action_seconds:20,bounty_cents:500,last_longer_cents:200,high_hand_cents:100,routing:'peer'};const response=await advanced.request(root,send({kind:'settings',settings}),f.env);expect(response.status).toBe(200);expect(f.writes).toHaveLength(1);expect(f.writes[0].sql).toContain('INSERT OR IGNORE INTO pkr_tournament_advanced_snapshots');expect(f.writes[0].sql).toContain('MAX(revision)');expect(f.writes[0].sql).toContain("em.role IN ('host','cohost')");expect(f.writes[0].sql).toContain('json_each');expect(f.writes[0].args[0]).toBe(1);expect((await advanced.request(root,send({kind:'settings',settings},1),f.env)).status).toBe(409);expect(f.writes).toHaveLength(1)});
 it('rejects incomplete or duplicate-name finishing evidence',()=>{const rows=[{user_id:'a',display_name:'Alpha',seat_number:1,buy_ins:1,buy_in_total:5000,cashout:null,net:null,settled_at:null},{user_id:'b',display_name:'Beta',seat_number:2,buy_ins:1,buy_in_total:5000,cashout:null,net:null,settled_at:null}];expect(finishingRoster(rows,[{player_name:'Beta',finishing_position:2}],'settled').valid).toBe(true);expect(finishingRoster(rows,[],'settled').valid).toBe(false);expect(finishingRoster(rows.map(p=>({...p,display_name:'Same'})),[{player_name:'Same',finishing_position:2}],'settled').valid).toBe(false)});
});

it('requires exact settled payload, balanced saved positions and matching immutable fingerprint',async()=>{
 const game={id:'g',event_id:'e',status:'settled',host_id:'host',tournament_status:'completed',results_token:'synthetic-token'};
 const rows=[{user_id:'a',display_name:'Alpha',seat_number:1,buy_ins:1,buy_in_total:5000,cashout:10000,net:5000,settled_at:123},{user_id:'b',display_name:'Beta',seat_number:2,buy_ins:1,buy_in_total:5000,cashout:0,net:-5000,settled_at:123}];
 const elims=[{player_name:'Beta',finishing_position:2}],payload={game_id:'g',settlement_id:'s1',results_token:game.results_token,variance:0,settled_at:123,results:rows.map((p,i)=>({...p,place:i+1}))},record={id:'s1',payload_json:JSON.stringify(payload)};
 const ref=await settlementReference(game,rows,elims,[record]);expect(ref).toMatch(/^[a-f0-9]{64}$/);
 expect(await settlementReference(game,rows,elims,[])).toBeNull();
 expect(await settlementReference(game,rows,elims,[record,record])).toBeNull();
 expect(await settlementReference({...game,status:'active'},rows,elims,[record])).toBeNull();
 expect(await settlementReference({...game,results_token:'another'},rows,elims,[record])).toBeNull();
 expect(await settlementReference(game,rows.map((p,i)=>i===0?{...p,cashout:9999}:p),elims,[record])).toBeNull();
 expect(await settlementReference(game,rows,elims,[{...record,payload_json:JSON.stringify({...payload,results:payload.results.map((p,i)=>i===0?{...p,place:2}:p)})}])).toBeNull();
 expect(await settlementReference({...game,host_id:'new-host'},rows,elims,[record])).not.toBe(ref);
});
