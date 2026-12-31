// N02: this is deliberately one exact notification destination, not a new
// authorisation rule or a general redirect allow-list. The game API remains
// authoritative for membership and separately accepted guest access.
export function invitedGameAlertPath(target:unknown,kind:unknown,gameId?:unknown):string|null {
 if(kind!=='waitlist_offer'||typeof target!=='string')return null;
 const match=/^\/invited-games\/([A-Za-z0-9_-]{1,128})$/.exec(target);
 return match&&(gameId===undefined||gameId===match[1])?target:null;
}
export async function verifySavedInvitedGameAlert(target:unknown,kind:unknown,eventId:string,read:(id:string)=>Promise<{game:{id:string;event_id:string};club_access:boolean}>):Promise<string>{
 const path=invitedGameAlertPath(target,kind);
 const unavailable='This invited game is no longer available for this club. Refresh your alerts or contact the host.';
 if(!path||!eventId)throw Error(unavailable);
 const gameId=path.slice('/invited-games/'.length);
 try{
  const saved=await read(gameId);
  if(saved?.game?.id!==gameId||saved.game.event_id!==eventId||saved.club_access!==true)throw Error(unavailable);
 }catch{throw Error(unavailable)}
 return path;
}
