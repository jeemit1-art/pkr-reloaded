import {describe,expect,it,vi,beforeEach} from 'vitest';
vi.mock('../middleware',async(importOriginal)=>{
  const actual=await importOriginal<typeof import('../middleware')>();
  return {...actual,
    authMiddleware:async(c:any,next:any)=>{c.set('userId','host-test');await next()},
    requireEventRole:async()=>true,
    getPlanStatus:async(_db:any,_host:string,free=false)=>free
      ?({is_active:true,free_game_available:true,plan:'trial',max_seats:9})
      :({is_active:true,free_game_available:false,plan:'pro',max_seats:15}),
  };
});
vi.mock('../push',()=>({sendPushToEvent:vi.fn(async()=>{}),sendPushToPlayer:vi.fn(async()=>{})}));
import games from './games';
import {sendPushToEvent} from '../push';

function fixture(clubStatus:'active'|'ended'='active'){
  const created:Array<{id:string;timestamp:number;seats:number}>=[];
  const tournamentStates:any[]=[];
  const tournamentLevels:any[]=[];
  const arrivalConfigs:any[]=[];
  const registrationPolicies:any[]=[];
  const freeClaims:any[]=[];
  const DB={
    prepare(sql:string){
      return {bind(...args:any[]){
        return {
          async first(){
            if(sql.includes('SELECT host_id,name,buy_in,status FROM events'))return {host_id:'host-test',name:'Test Room',buy_in:2000,status:clubStatus};
            if(sql.includes('SELECT name FROM events'))return {name:'Test Room'};
            if(sql.includes('FROM games g WHERE g.id=') || sql.includes('SELECT * FROM games WHERE id='))return {
              id:created[0]?.id,event_id:'room-test',scheduled_at:created[0]?.timestamp,
              seats:created[0]?.seats,status:'scheduled'};
            return null;
          },
          async run(){
            if(sql.startsWith('INSERT INTO games('))created.push({id:args[0],timestamp:args[2],seats:args[5]});
            else if(sql.startsWith('INSERT INTO tournament_state('))tournamentStates.push(args);
            else if(sql.startsWith('INSERT INTO tournament_levels('))tournamentLevels.push(args);
            else if(sql.startsWith('INSERT INTO game_rsvp_arrivals('))arrivalConfigs.push(args);
            else if(sql.startsWith('INSERT INTO tournament_registration_policy('))registrationPolicies.push(args);
            else if(sql.startsWith('INSERT INTO host_free_first_games('))freeClaims.push(args);
            else throw Error('Unexpected D1 write: '+sql);
            return {meta:{changes:1}};
          }
        };
      }};
    },
    async batch(commands:any[]){return Promise.all(commands.map(cmd=>cmd.run()))}
  };
  const env:any={DB,KV:{},FRONTEND_URL:'https://example.invalid',PKR_ENV:'staging'};
  const ctx:any={waitUntil:(promise:Promise<unknown>)=>{void promise}};
  const post=(body:Record<string,unknown>)=>games.request('https://example.invalid/events/room-test/games',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  },env,ctx);
  return {created,tournamentStates,tournamentLevels,arrivalConfigs,registrationPolicies,freeClaims,post,env};
}
beforeEach(()=>vi.clearAllMocks());

describe('bounded repeating poker-night scheduling',()=>{
  const start=1793509200;
  it('blocks new schedules in an archived club without writing or notifying',async()=>{
    const f=fixture('ended');
    const res=await f.post({scheduled_at:start,seats:8});
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({code:'CLUB_ARCHIVED'});
    expect(f.created).toHaveLength(0);
    expect(f.freeClaims).toHaveLength(0);
    expect(f.tournamentStates).toHaveLength(0);
    expect(sendPushToEvent).not.toHaveBeenCalled();
  });
  it('creates a single game when recurrence is not requested',async()=>{
    const f=fixture();
    const res=await f.post({scheduled_at:start,seats:8});
    expect(res.status).toBe(201);
    expect(f.created).toHaveLength(1);
    expect(f.created[0].timestamp).toBe(start);
    expect(sendPushToEvent).toHaveBeenCalledTimes(1);
  });
  it.each([['weekly',7],['fortnightly',14]] as const)(
    'creates four %s sessions atomically with one notification',async(repeat,days)=>{
      const f=fixture();
      const res=await f.post({scheduled_at:start,seats:8,repeat});
      expect(res.status).toBe(201);
      expect(f.created).toHaveLength(4);
      expect(f.created.map(s=>s.timestamp)).toEqual(
        [0,1,2,3].map(i=>start+i*days*86400));
      expect(new Set(f.created.map(s=>s.id)).size).toBe(4);
      expect(sendPushToEvent).toHaveBeenCalledTimes(1);
    }
  );
  it('creates a full tournament structure alongside the scheduled game',async()=>{
    const f=fixture();
    const res=await f.post({scheduled_at:start,seats:9,format:'tournament',starting_chips:15000});
    expect(res.status).toBe(201);
    expect(f.created).toHaveLength(1);
    expect(f.tournamentStates).toHaveLength(1);
    expect(f.tournamentStates[0][3]).toBe(15000);
    expect(f.tournamentLevels).toHaveLength(20);
    expect(f.tournamentLevels.map(row=>row[2])).toEqual(Array.from({length:20},(_,i)=>i+1));
  });
  it('persists custom host RSVP arrival choices alongside a new game when V2 is active',async()=>{
    const f=fixture();
    f.env.PKR_RSVP_V2='1';
    const response=await f.post({scheduled_at:start,seats:8,rsvp_arrival_times:['20:00','19:00']});
    expect(response.status).toBe(201);
    expect(f.arrivalConfigs).toHaveLength(1);
    expect(JSON.parse(f.arrivalConfigs[0][1])).toEqual(['19:00','20:00']);
  });
  it('fails closed when RSVP schema is unavailable, and rejects duplicated arrival times',async()=>{
    const f=fixture();
    expect((await f.post({scheduled_at:start,rsvp_arrival_times:['19:00']})).status).toBe(503);
    f.env.PKR_RSVP_V2='1';
    expect((await f.post({scheduled_at:start,rsvp_arrival_times:['19:00','19:00']})).status).toBe(400);
    expect(f.created).toHaveLength(0);
  });
  it('claims exactly one cash-game session under the gated one-free-game offer',async()=>{
    const f=fixture();
    f.env.PKR_FREE_FIRST_GAME_V1='1';
    const res=await f.post({scheduled_at:start,seats:9});
    expect(res.status).toBe(201);
    expect(f.created).toHaveLength(1);
    expect(f.freeClaims).toHaveLength(1);
    expect(f.freeClaims[0]).toEqual(['host-test','room-test',f.created[0].id]);
    expect(f.tournamentStates).toHaveLength(0);
  });
  it('does not allow promo tournament, repeats, or more than nine seats',async()=>{
    const f=fixture();
    f.env.PKR_FREE_FIRST_GAME_V1='1';
    expect((await f.post({scheduled_at:start,format:'rebuy'})).status).toBe(402);
    expect((await f.post({scheduled_at:start,repeat:'weekly'})).status).toBe(402);
    expect((await f.post({scheduled_at:start,seats:10})).status).toBe(402);
    expect(f.created).toHaveLength(0);
    expect(f.freeClaims).toHaveLength(0);
  });
  it('rejects unknown recurrence and never creates records',async()=>{
    const f=fixture();
    const res=await f.post({scheduled_at:start,repeat:'every-day'});
    expect(res.status).toBe(400);
    expect(f.created).toHaveLength(0);
  });
});

describe('atomic custom pre-game tournament creation',()=>{
 const config={format:'rebuy',starting_chips:20000,buy_in_amount:5000,rebuy_allowed:true,rebuy_levels:1,addon_allowed:true,addon_chips:10000,payout_structure:[{place:1,pct:70},{place:2,pct:30}],levels:[{level_num:1,small_blind:25,big_blind:50,ante:0,duration_secs:1200,is_break:false},{level_num:2,small_blind:0,big_blind:0,ante:0,duration_secs:600,is_break:true},{level_num:3,small_blind:50,big_blind:100,ante:25,duration_secs:1200,is_break:false}]};
 const input={scheduled_at:2000000000,seats:9,format:'rebuy',starting_chips:20000,tournament_config:config,late_registration_cutoff:3,repeat:'weekly',repeat_count:2};
 function ready(f:ReturnType<typeof fixture>){Object.assign(f.env,{PKR_RSVP_V2:'1',PKR_TOURNAMENT_LATE_POLICY_V1:'1',PKR_FINANCIAL_ACTOR_AUDIT:'1'})}
 it('writes all reviewed settings for each independent session in the same creation batch',async()=>{const f=fixture();ready(f);expect((await f.post(input)).status).toBe(201);expect(f.created).toHaveLength(2);expect(f.tournamentStates.map(r=>r.slice(3,10))).toEqual(Array.from({length:2},()=>[20000,5000,1,1,1,10000,JSON.stringify(config.payout_structure)]));expect(f.registrationPolicies).toEqual(f.created.map(g=>[g.id,3,'host-test']));expect(f.tournamentLevels).toHaveLength(6);expect(f.tournamentLevels[2].slice(2)).toEqual([3,50,100,25,1200,0]);expect(sendPushToEvent).toHaveBeenCalledTimes(1)});
 it('permits exact approved production custom setup only',async()=>{const f=fixture();ready(f);f.env.PKR_ENV='production';f.env.PKR_RELEASE_COMMIT='a'.repeat(40);expect((await f.post(input)).status).toBe(503);f.env.PKR_HOST_FEATURES_APPROVED_COMMIT='b'.repeat(40);expect((await f.post(input)).status).toBe(503);expect(f.created).toEqual([]);f.env.PKR_HOST_FEATURES_APPROVED_COMMIT=f.env.PKR_RELEASE_COMMIT;expect((await f.post(input)).status).toBe(201);expect(f.created).toHaveLength(2)});
 it('rejects unsupported deployment or inconsistent setup before any write',async()=>{const f=fixture();expect((await f.post(input)).status).toBe(503);ready(f);for(const bad of [{...input,late_registration_cutoff:2},{...input,starting_chips:1000},{...input,format:'cash'},{...input,tournament_config:{...config,payout_structure:[{place:1,pct:99}]}},{...input,tournament_config:{...config,rebuy_levels:2}}])expect((await f.post(bad)).status).toBe(400);expect(f.created).toEqual([]);expect(f.tournamentStates).toEqual([]);expect(f.registrationPolicies).toEqual([])});
});
