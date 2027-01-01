// Filter authorised saved rows only; never infer a transfer from its amount or names.
type GameRow={game:{id:string};transfer:{id?:string|null}};
export function gameScopedPaymentRows<T extends GameRow>(rows:readonly T[],gameId:string,transferId=''):T[]{
 if(transferId&&!gameId)return [];
 const scoped=rows.filter(r=>!gameId||r.game.id===gameId);
 if(!transferId)return scoped;
 const exact=scoped.filter(r=>r.transfer.id===transferId);
 return exact.length===1?exact:[];
}
