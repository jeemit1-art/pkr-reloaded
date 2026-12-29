
import {readBlindTerms,type BlindTerms} from './hand-blind-terms';
export const handTermsInsertSQL=`
 INSERT INTO hand_blind_terms(hand_id,game_id,nominal_small_blind,nominal_big_blind,confirmed_by)
 VALUES(?,?,?,?,?)
`;
export function handTermsBindings(hand:string,game:string,terms:BlindTerms,actor:string){
 return [hand,game,terms.nominal_small_blind,terms.nominal_big_blind,actor];
}
export const handAnteInsertSQL=`INSERT INTO hand_ante_terms(hand_id,game_id,nominal_ante) VALUES(?,?,?)`;
export const handBbAnteInsertSQL=`INSERT INTO hand_bb_ante_terms(hand_id,game_id) VALUES(?,?)`;
export async function loadHandTerms(db:D1Database,enabled:boolean,game:string,hand:string,anteEnabled=false):Promise<BlindTerms|null>{
 if(!enabled)return null;
 const row=await db.prepare('SELECT nominal_small_blind,nominal_big_blind FROM hand_blind_terms WHERE game_id=? AND hand_id=?').bind(game,hand).first<BlindTerms>();
 if(!row)return null;
 const ante=anteEnabled?await db.prepare('SELECT nominal_ante FROM hand_ante_terms WHERE hand_id=? AND game_id=?').bind(hand,game).first<{nominal_ante:number}>():null;
 const bb=ante?await db.prepare('SELECT hand_id FROM hand_bb_ante_terms WHERE hand_id=? AND game_id=?').bind(hand,game).first<{hand_id:string}>():null;
 return readBlindTerms({...row,...(ante??{}),...(bb?{nominal_ante_mode:'big_blind_first'}:{})});
}
