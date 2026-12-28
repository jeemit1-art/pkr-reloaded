// Native system picker integration. All processing is local and explicit.
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {File,Paths} from 'expo-file-system';
import {checkedCsvName,checkedCsv,checkedImageDimensions,checkedAvatar,ownedCacheUri} from './picker-records';
function cacheFile(uri:string){
 if(!ownedCacheUri(uri,Paths.cache.uri))throw Error('The system did not return a private temporary copy. Please try again.');
 return new File(uri);
}
function removeCopy(uri:string){const f=cacheFile(uri);if(f.exists)f.delete();if(f.exists)throw Error('A temporary picker copy could not be removed. Clear PKR cache before retrying.')}
export async function pickHistoricalCsv(){
 const result=await DocumentPicker.getDocumentAsync({type:['text/csv','text/comma-separated-values','text/plain','application/csv','application/vnd.ms-excel'],multiple:false,copyToCacheDirectory:true});
 if(result.canceled)return null;
 if(result.assets.length!==1)throw Error('Select a single CSV file.');
 const asset=result.assets[0],file=cacheFile(asset.uri);
 try{
  const name=checkedCsvName(asset.name,file.size);
  if(typeof asset.size==='number'&&asset.size!==file.size)throw Error('The selected file size changed. Choose it again.');
  const raw=await file.text(),review=checkedCsv(raw);
  return {name,raw,review};
 }finally{removeCopy(asset.uri)}
}
export async function pickProfileAvatar(){
 // OS single-selection dialog, no camera, microphone or broad library
 // permission request. The selected image remains local until profile save.
 const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false,allowsEditing:false,quality:1,base64:false,exif:false});
 if(result.canceled)return null;
 if(result.assets.length!==1)throw Error('Select one profile photo.');
 const asset=result.assets[0],file=cacheFile(asset.uri);
 const temporary=new Set<string>([asset.uri]);
 try{
  if(asset.type&&asset.type!=='image'||typeof asset.mimeType==='string'&&!/^image\/(jpeg|png|webp|heic|heif)$/i.test(asset.mimeType))throw Error('Select a supported still photo.');
  const crop=checkedImageDimensions(asset.width,asset.height,file.size);
  for(const size of [128,96]){
   const context=ImageManipulator.manipulate(asset.uri);
   const rendered=await context.crop(crop).resize({width:size,height:size}).renderAsync();
   try{
    const output=await rendered.saveAsync({format:SaveFormat.JPEG,compress:0.76,base64:true});
    if(output.uri!==asset.uri){cacheFile(output.uri);temporary.add(output.uri)}
    const avatar=checkedAvatar(output.base64,output.width,output.height);
    if(avatar)return avatar;
   }finally{rendered.release();context.release()}
  }
  throw Error('The reduced photo exceeds the profile size limit. Try a different photo.');
 }finally{
  let failed=false;for(const uri of temporary){try{removeCopy(uri)}catch{failed=true}}
  if(failed)throw Error('A temporary image could not be removed. Clear PKR cache before retrying.');
 }
}
