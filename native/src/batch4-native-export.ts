import {Platform,Share} from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
// Use the already installed filesystem library, and only a destination the
// user explicitly selects. No server upload or automatic file sharing.
export async function exportPersonalFile(base:'pkr-my-results'|'pkr-game'|'pkr-my-payments'|'pkr-club-payments',extension:'csv'|'ics',text:string,verify:()=>Promise<void>){
 if(!text||text.length>2000000)throw Error('The selected export is empty or too large.');
 const mime=extension==='csv'?'text/csv':'text/calendar',name=base+'-'+Crypto.randomUUID();
 await verify();
 if(Platform.OS==='android'){
  const permission=await FS.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if(!permission.granted)return 'Export cancelled. No file was created.';
  await verify();
  const uri=await FS.StorageAccessFramework.createFileAsync(permission.directoryUri,name,mime);
  try{await FS.writeAsStringAsync(uri,text);if(await FS.readAsStringAsync(uri)!==text)throw Error('File readback did not match.');await verify();return 'File saved and verified in the selected folder. Open it with a compatible app.'}
  catch(e){await FS.deleteAsync(uri,{idempotent:true}).catch(()=>{});throw e;}
 }
 if(Platform.OS!=='ios'||!FS.cacheDirectory)throw Error('File export is unavailable on this device.');
 const uri=FS.cacheDirectory+name+'.'+extension;
 try{await FS.writeAsStringAsync(uri,text);if(await FS.readAsStringAsync(uri)!==text)throw Error('File readback did not match.');await verify();const outcome=await Share.share({url:uri,title:base+'.'+extension});return outcome.action===Share.dismissedAction?'Export cancelled.':'File share sheet returned. PKR cannot verify which app imported or saved the file.'}
 finally{await FS.deleteAsync(uri,{idempotent:true}).catch(()=>{});}
}
