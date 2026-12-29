import {useEffect,useState} from 'react';
import * as api from './api';
/** Membership-scoped server capability. No speculative production visibility,
 * and a club/account switch cannot reuse a previously approved capability. */
export function useHostFeature(roomId:string,memberId:string,key:'advanced_tournament'|'coordination'){
 const [saved,setSaved]=useState<{roomId:string;memberId:string;key:string;enabled:boolean}|null>(null);
 useEffect(()=>{let active=true;setSaved(null);
 if(api.nativeEnvironment!=='production'||!roomId||!memberId)return;
 void Promise.all([api.getRoomDetail(roomId),api.getMe()]).then(([room,me])=>{
  const member=room.members?.find(m=>m.id===memberId);
  if(active&&room.id===roomId&&me.id===memberId&&member&&(key==='coordination'||['host','cohost'].includes(member.role)))setSaved({roomId,memberId,key,enabled:room.host_features?.version===1&&room.host_features[key]===true});
 }).catch(()=>{});return()=>{active=false};
 },[roomId,memberId,key]);
 return api.nativeEnvironment==='staging'||(api.nativeEnvironment==='production'&&saved?.roomId===roomId&&saved.memberId===memberId&&saved.key===key&&saved.enabled===true);
}
