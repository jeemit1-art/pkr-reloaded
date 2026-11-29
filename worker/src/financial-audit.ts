import type {Env} from './types';

// Each context is inserted, used by database triggers and removed in the
// SAME D1 batch. D1 batches are transactional; another request cannot
// observe a context, and a failed mutation cannot leave attributed rows.
// No actor identity is ever accepted from request JSON.
type RoleRank=1|2|3;
export async function financialBatch(c:{env:Env;get:(key:'userId')=>unknown},gameId:string,action:string,statements:D1PreparedStatement[],rank:RoleRank=2,newGameEventId?:string):Promise<D1Result[]>{
 const env=c.env;
 if(env.PKR_FINANCIAL_ACTOR_AUDIT!=='1')return env.DB.batch(statements);
 if(!statements.length||statements.length>500)throw Error('Invalid financial write batch');
 const actor=c.get('userId');
 if(typeof actor!=='string'||!actor||!gameId||!(/^[a-z][a-z0-9_]{0,63}$/).test(action))throw Error('Verified financial actor required');
 const requestId=crypto.randomUUID();
 // Recheck the authenticated actor's room role within the same transaction.
 // An absent or revoked membership violates NOT NULL and rolls back the batch.
 const begin=newGameEventId?env.DB.prepare(`
  INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id)
  VALUES(?,(SELECT em.user_id FROM event_members em WHERE em.event_id=? AND em.user_id=? AND em.role='host'),?,?)
 `).bind(gameId,newGameEventId,actor,action,requestId):env.DB.prepare(`
  INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id)
  VALUES(?,(SELECT em.user_id FROM games g JOIN event_members em ON em.event_id=g.event_id
   WHERE g.id=? AND em.user_id=? AND
   (CASE em.role WHEN 'host' THEN 3 WHEN 'cohost' THEN 2 WHEN 'member' THEN 1 ELSE 0 END)>=?),?,?)
 `).bind(gameId,gameId,actor,rank,action,requestId);
 const end=env.DB.prepare('DELETE FROM pkr_financial_write_context WHERE game_id=? AND request_id=?').bind(gameId,requestId);
 const result=await env.DB.batch([begin,...statements,end]);
 if(result.length!==statements.length+2||result[0]?.meta?.changes!==1||result[result.length-1]?.meta?.changes!==1)
  throw Error('Financial audit transaction could not be verified');
 return result.slice(1,-1);
}
export async function financialWrite(c:{env:Env;get:(key:'userId')=>unknown},gameId:string,action:string,statement:D1PreparedStatement,rank:RoleRank=2):Promise<D1Result>{
 if(c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1')return statement.run();
 return (await financialBatch(c,gameId,action,[statement],rank))[0];
}
