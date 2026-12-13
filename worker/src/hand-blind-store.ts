
import {readBlindTerms,type BlindTerms} from './hand-blind-terms';
export const handTermsInsertSQL=`
 INSERT INTO hand_blind_terms(hand_id,game_id,nominal_small_blind,nominal_big_blind,confirmed_by)
 VALUES(?,?,?,?,?)
`;
export function handTermsBindings(hand:string,game:string,terms:BlindTerms,actor:string){
 return [hand,game,terms.nominal_small_blind,terms.nominal_big_blind,actor];
}
export async function loadHandTerms(db:D1Database,enabled:boolean,game:string,hand:string):Promise<BlindTerms|null>{
 if(!enabled)return null;
 const row=await db.prepare('SELECT nominal_small_blind,nominal_big_blind FROM hand_blind_terms WHERE game_id=? AND hand_id=?').bind(game,hand).first<BlindTerms>();
 return row?readBlindTerms(row):null;
}
