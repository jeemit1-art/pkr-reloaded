
/** Explicitly observed, immutable nominal blind amounts, in whole chips.
 * No inference from currency, a short post or a later tournament level. */
export type BlindTerms={nominal_small_blind:number;nominal_big_blind:number;nominal_ante?:number};
export function readBlindTerms(raw:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown}):BlindTerms|null{
 const small=raw.nominal_small_blind,big=raw.nominal_big_blind,ante=raw.nominal_ante??0;
 if(typeof ante!=='number'||!Number.isSafeInteger(ante)||ante<0||ante>500000000)throw Error('Confirm a nonnegative whole-chip per-player ante.');
 if(small==null&&big==null&&ante===0)return null;
 if(typeof small!=='number'||typeof big!=='number'||!Number.isSafeInteger(small)||!Number.isSafeInteger(big)||small<1||big<=small||big>500000000)
  throw Error('Confirm positive whole-chip small and big blinds; the big blind must exceed the small blind.');
 return {nominal_small_blind:small,nominal_big_blind:big,...(ante>0?{nominal_ante:ante}:{})};
}
export function sameBlindTerms(a:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown},b:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown}){
 return JSON.stringify(readBlindTerms(a))===JSON.stringify(readBlindTerms(b));
}
