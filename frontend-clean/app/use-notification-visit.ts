'use client';
import {useCallback,useEffect,useState} from 'react';
import {browserNotificationVisit} from '@domain/notification-visit';
export function useNotificationVisit(memberId:string,roomId:string,registered:boolean){
 const scope=JSON.stringify([memberId,roomId]);
 const [state,setState]=useState<{scope:string;dismissed:boolean}>({scope:'',dismissed:false});
 useEffect(()=>{const visit=browserNotificationVisit();if(!visit)return;
  const read=()=>setState({scope,dismissed:visit.isDismissed(scope)});
  const off=visit.subscribe(read);read();return off;
 },[scope]);
 useEffect(()=>{if(registered)browserNotificationVisit()?.registered(scope)},[scope,registered]);
 const dismiss=useCallback(()=>browserNotificationVisit()?.dismiss(scope),[scope]);
 return {dismissed:!registered&&state.scope===scope&&state.dismissed,dismiss};
}
