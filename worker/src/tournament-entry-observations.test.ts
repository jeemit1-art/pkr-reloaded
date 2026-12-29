
import {it,expect} from 'vitest';
import {reviewEntryBatch,receiptsBeforeLocalEntries,type TournamentEntryPolicy} from './tournament-entry-observations';
import {offlineTournamentEntryCreditSQL,offlineTournamentEntryReceiptSQL,offlineTournamentEntryBindings} from './tournament-hand-evidence';
const roster:[string,number,number,string][]=[['a',1,1,'A'],['b',2,1,'B']];
const id='native-entry-11111111-1111-4111-8111-111111111111',policy:TournamentEntryPolicy=[1,100,1,4,1,50],entry=[id,'b',2,'rebuy',100,2500,1];
it('uses configured amounts and observed receipts without charging twice',()=>{
 const rows=reviewEntryBatch([entry],policy,roster,[]);
 const bindings=offlineTournamentEntryBindings('g',1,policy,rows,roster)[0];
 expect(bindings.credit.length).toBe(offlineTournamentEntryCreditSQL.match(/\?/g)?.length);
 expect(bindings.receipt.length).toBe(offlineTournamentEntryReceiptSQL.match(/\?/g)?.length);
 expect(()=>reviewEntryBatch([entry],policy,roster,['b'])).toThrow();
 expect(()=>reviewEntryBatch([[...entry.slice(0,4),99,...entry.slice(5)]],policy,roster,[])).toThrow();
 const players=roster.map(p=>({user_id:p[0],seat_number:p[1],display_name:p[3]}));
 const saved=[[id,'B','rebuy',100,2500,123],['old','A','addon',50,1000,100]];
 expect(receiptsBeforeLocalEntries(saved,rows,players)).toEqual([saved[1]]);
 expect(()=>receiptsBeforeLocalEntries([saved[1]],rows,players)).toThrow();
 expect(()=>receiptsBeforeLocalEntries([[id,'B','rebuy',100,2501,123]],rows,players)).toThrow();
});
