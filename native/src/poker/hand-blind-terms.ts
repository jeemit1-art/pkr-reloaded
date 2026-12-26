
/** Explicitly observed, immutable nominal blind amounts, in whole chips.
 * No inference from currency, a short post or a later tournament level. */
export type BlindTerms={nominal_small_blind:number;nominal_big_blind:number;nominal_ante?:number;nominal_ante_mode?:'big_blind_first'};
export function readBlindTerms(raw:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown;nominal_ante_mode?:unknown}):BlindTerms|null{
 const small=raw.nominal_small_blind,big=raw.nominal_big_blind,ante=raw.nominal_ante??0,mode=raw.nominal_ante_mode;
 if(mode!==undefined&&mode!==null&&mode!=='individual'&&mode!=='big_blind_first')throw Error('Select an explicit supported ante convention.');
 if(mode==='big_blind_first'&&ante===0)throw Error('A big-blind ante requires a positive nominal amount.');
 if(typeof ante!=='number'||!Number.isSafeInteger(ante)||ante<0||ante>500000000)throw Error('Confirm a nonnegative whole-chip per-player ante.');
 if(small==null&&big==null&&ante===0)return null;
 if(typeof small!=='number'||typeof big!=='number'||!Number.isSafeInteger(small)||!Number.isSafeInteger(big)||small<1||big<=small||big>500000000)
  throw Error('Confirm positive whole-chip small and big blinds; the big blind must exceed the small blind.');
 return {nominal_small_blind:small,nominal_big_blind:big,...(ante>0?{nominal_ante:ante,...(mode==='big_blind_first'?{nominal_ante_mode:mode}:{})}:{})};
}
export function sameBlindTerms(a:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown;nominal_ante_mode?:unknown},b:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown;nominal_ante_mode?:unknown}){
 return JSON.stringify(readBlindTerms(a))===JSON.stringify(readBlindTerms(b));
}

/** Explicit BB-first rule: reserve the live big blind before paying its
 * separate dead ante. Zero actual ante means no synthetic zero-chip action. */
export function expectedAnte(terms:BlindTerms|null,seat:number,bb:number,opening:number){
 const ante=terms?.nominal_ante??0;
 return terms?.nominal_ante_mode==='big_blind_first'?(seat===bb?Math.min(ante,Math.max(0,opening-terms.nominal_big_blind)):0):Math.min(ante,opening);
}
export const deadAnte=(action:string)=>action==='ante'||action==='bbante';
