import {pendingLocalActions} from './batch5-update-safety';
export function assertAccountExitSafe(store:Pick<Storage,'length'|'key'|'getItem'>,pendingRuntime:()=>boolean,retainedWork:()=>boolean){
 try{
  if(pendingRuntime()||pendingLocalActions(store)||retainedWork())throw Error('pending');
 }catch{throw Error('PKR cannot confirm that all game actions and retained drafts are resolved. Finish and synchronise them before signing out or switching accounts.');}
}
