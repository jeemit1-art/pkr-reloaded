import * as Crypto from 'expo-crypto';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {maxPeerPayload,privateAddress,type Pair} from './peer-hand-transfer';
type Lan={receive:(ip:string,timeoutMs:number)=>Promise<string>;send:(ip:string,payload:string)=>Promise<void>};
const native=requireOptionalNativeModule<Lan>('PKRPeerLan');
export const peerLanAvailable=!!native;
export async function newPeerPair():Promise<Pair>{
 const key=await Crypto.AESEncryptionKey.generate();
 return {pair:Crypto.randomUUID().replace(/-/g,''),secret:await key.encoded('hex')};
}
export async function sendCheckpoint(ip:string,raw:string,pair:Pair){
 if(!native)throw Error('Install a native PKR build with the local network module.');
 const ascii=raw.replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 if(ascii.length>maxPeerPayload)throw Error('Checkpoint is too large; reconcile earlier hands online.');
 const key=await Crypto.AESEncryptionKey.import(pair.secret,'hex');
 const sealed=await Crypto.aesEncryptAsync(Uint8Array.from(ascii,c=>c.charCodeAt(0)),key);
 const payload=await sealed.combined('base64');
 if(typeof payload!=='string')throw Error('Checkpoint encryption failed.');
 await native.send(privateAddress(ip),payload);
}
export async function receiveEncryptedCheckpoint(ip:string,pair:Pair,timeoutMs=90000){
 if(!native)throw Error('Install a native PKR build with the local network module.');
 const ciphertext=await native.receive(privateAddress(ip),Math.max(1000,Math.min(90000,timeoutMs)));
 if(ciphertext.length>3_000_000)throw Error('Checkpoint exceeds the transfer limit.');
 const key=await Crypto.AESEncryptionKey.import(pair.secret,'hex');
 const bytes=await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromCombined(ciphertext),key);
 if(typeof bytes==='string'||bytes.length>maxPeerPayload)throw Error('Invalid encrypted checkpoint.');
 let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return raw;
}
