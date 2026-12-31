'use client';
import {useCallback,useSyncExternalStore} from 'react';
import {getToken,subscribeAuthSession} from '@domain/api';
import {pushTestRetry,pushTestScope} from '@domain/push-test-retry';
// Shared by clean workspace, legacy account and installation guide. Updating
// the countdown never requests permission, registers a device or sends a test.
export function usePushTestRetry(roomId:string):number {
 const subscribe=useCallback((onChange:()=>void)=>{
  const unsubscribe=pushTestRetry.subscribe(onChange),auth=subscribeAuthSession(onChange);
  const timer=window.setInterval(onChange,1000);
  return()=>{unsubscribe();auth();window.clearInterval(timer)};
 },[]);
 const snapshot=useCallback(()=>{try{return pushTestRetry.seconds(pushTestScope(roomId,getToken()))}catch{return 0}},[roomId]);
 return useSyncExternalStore(subscribe,snapshot,()=>0);
}
