import type {RsvpBoard} from './api';
export type Profile={profile_key:string;screen_name:string|null;avatar_emoji:string|null;avatar_data:string|null;phone:string|null;preferred_contact:string;private_notes:string|null;updated_at:number};
export const avatars=['♠️','♥️','♣️','♦️','🃏','😎','👑','🎲','🐯','🦊','🐻','🦁','🐼','🔥','⭐','🎯'];
export function unpackProfile(list:Profile[],id:string){
 const key='member:'+id,rows=list.filter(p=>p.profile_key===key);
 if(rows.length>1)throw Error('Duplicate player profiles. Review club records.');
 return rows[0]??{profile_key:key,screen_name:null,avatar_emoji:null,avatar_data:null,phone:null,preferred_contact:'none',private_notes:null,updated_at:0};
}
export function sameProfile(a:Profile,b:Profile){
 return a.profile_key===b.profile_key&&a.screen_name===b.screen_name&&a.avatar_data===b.avatar_data&&a.avatar_emoji===b.avatar_emoji&&a.phone===b.phone&&a.preferred_contact===b.preferred_contact&&a.private_notes===b.private_notes&&a.updated_at===b.updated_at;
}
export function attendance(board:RsvpBoard,room:string,game:string,when:string,origin:string){
 if(board.event.id!==room||board.game.id!==game||!['scheduled','lobby'].includes(board.game.status)||
  !Array.isArray(board.guests)||new Set(board.guests.map(g=>g.id)).size!==board.guests.length||
  board.guests.some(g=>!g.id||!['yes','maybe','no'].includes(g.status)))throw Error('Refresh this game before sharing.');
 const count=(status:string)=>board.guests.filter(g=>g.status===status).length;
 return [board.event.name+' · '+when,'RSVP update · '+count('yes')+' coming · '+count('maybe')+' maybe · '+count('no')+' declined',
  'Club members can check the latest list and respond here',origin+'/games/'+encodeURIComponent(game)+'/rsvp'].join('\n');
}
