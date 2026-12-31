import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import {deliveryEvidence,parseEvidence,confirmEvidence,evidenceKey,type DeliveryEvidence} from './device-delivery';
async function keyFor(environment:string,user:string,room:string,token:string){
 if(!environment||!user||!room||!token)return null;
 const digest=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,JSON.stringify([environment,user,room,token]));return evidenceKey(digest);
}
export async function readNativeEvidence(environment:string,user:string,room:string,token:string):Promise<DeliveryEvidence|null>{try{const key=await keyFor(environment,user,room,token);return key?parseEvidence(await SecureStore.getItemAsync(key)):null}catch{return null}}
export async function recordNativeEvidence(environment:string,user:string,room:string,token:string,ack:unknown){try{const key=await keyFor(environment,user,room,token);if(key)await SecureStore.setItemAsync(key,JSON.stringify(deliveryEvidence(ack)))}catch{/* local device storage may be unavailable */}}
export async function confirmNativeEvidence(environment:string,user:string,room:string,token:string,expected:number){const key=await keyFor(environment,user,room,token);if(!key)throw Error('Current device could not be verified.');const next=confirmEvidence(parseEvidence(await SecureStore.getItemAsync(key)),expected);if(!next)throw Error('Saved test changed. Recheck before confirming receipt.');await SecureStore.setItemAsync(key,JSON.stringify(next));}
