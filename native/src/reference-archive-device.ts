import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as api from './api';
import {verifyRoster} from './native-history';
import {createReferenceArchive,type ArchiveScope} from './reference-archive';
const store={get:(k:string)=>SecureStore.getItemAsync(k),set:(k:string,v:string)=>SecureStore.setItemAsync(k,v,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:(k:string)=>SecureStore.deleteItemAsync(k)};
export const deviceReferenceArchive=createReferenceArchive(store,s=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,s,{encoding:Crypto.CryptoEncoding.HEX}));
export async function verifyArchiveAccess(roomId:string,accountId:string):Promise<ArchiveScope>{
 const environment=api.nativeEnvironment;
 if(environment!=='staging'&&environment!=='production')throw Error('The current app environment is not configured.');
 const [room,me]=await Promise.all([api.getRoomDetail(roomId),api.getMe()]);
 verifyRoster(room,me,roomId,accountId);
 return {environment,accountId,roomId};
}
