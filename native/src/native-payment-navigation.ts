// A destination is presentation state, never authorisation. Keep the entry key
// stable when a filter is cleared so existing section/scroll state survives.
export type PaymentGameTarget={scope:string;gameId:string;entryId:string};
export function paymentGameEntry(scope:string,gameId:string):PaymentGameTarget|null{
 return scope&&gameId?{scope,gameId,entryId:gameId}:null;
}
export function paymentGameSelection(target:PaymentGameTarget|null,scope:string){
 return target&&target.scope===scope?{gameId:target.gameId,entryKey:target.entryId}:{gameId:'',entryKey:''};
}
export function clearPaymentGame(target:PaymentGameTarget|null,scope:string,gameId:string){
 return target?.scope===scope&&target.gameId===gameId?{...target,gameId:''}:target;
}
