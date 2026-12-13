
/** Explicitly observed, immutable nominal blind amounts, in whole chips.
 * No inference from currency, a short post or a later tournament level. */
export type BlindTerms={nominal_small_blind:number;nominal_big_blind:number};
export function readBlindTerms(raw:{nominal_small_blind?:unknown;nominal_big_blind?:unknown}):BlindTerms|null{
 const small=raw.nominal_small_blind,big=raw.nominal_big_blind;
 if(small==null&&big==null)return null;
 if(typeof small!=='number'||typeof big!=='number'||!Number.isSafeInteger(small)||!Number.isSafeInteger(big)||small<1||big<=small||big>500000000)
  throw Error('Confirm positive whole-chip small and big blinds; the big blind must exceed the small blind.');
 return {nominal_small_blind:small,nominal_big_blind:big};
}
export function sameBlindTerms(a:{nominal_small_blind?:unknown;nominal_big_blind?:unknown},b:{nominal_small_blind?:unknown;nominal_big_blind?:unknown}){
 return JSON.stringify(readBlindTerms(a))===JSON.stringify(readBlindTerms(b));
}
