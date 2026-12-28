// Pure bounded picker validation, independent from OS and network APIs.
import {reviewSource,type ImportReview} from './native-history.ts';
export const maxCsvBytes=512000,maxPhotoBytes=20*1024*1024,maxAvatarLength=48000;
export function checkedCsvName(name:string,size:number|undefined){
 if(typeof name!=='string'||name.length>255||!/^.+\.csv$/i.test(name)||/[\x00-\x1f\x7f/\\]/.test(name)||!Number.isSafeInteger(size)||size!<1||size!>maxCsvBytes)throw Error('Choose one CSV file of 500 KB or less.');
 return name;
}
export function checkedCsv(raw:string):ImportReview{
 if(typeof raw!=='string'||!raw||raw.includes('\ufffd')||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw))throw Error('Use a valid UTF-8 CSV text file.');
 let bytes=0;
 for(const c of raw){const n=c.codePointAt(0)!;bytes+=n<=0x7f?1:n<=0x7ff?2:n<=0xffff?3:4;if(bytes>maxCsvBytes)throw Error('CSV exceeds 500 KB.');}
 return reviewSource(raw);
}
export function checkedImageDimensions(width:number,height:number,bytes:number){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>12000||height>12000||width*height>40_000_000||!Number.isSafeInteger(bytes)||bytes<1||bytes>maxPhotoBytes)throw Error('Choose a supported photo of up to 20 MB and 40 megapixels.');
 const side=Math.min(width,height);
 return {originX:Math.floor((width-side)/2),originY:Math.floor((height-side)/2),width:side,height:side};
}
export function checkedAvatar(base64:unknown,width:number,height:number){
 if(width!==height||![128,96].includes(width)||typeof base64!=='string'||base64.length%4!==0||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(base64))throw Error('The selected photo could not be converted to a small JPEG.');
 const uri='data:image/jpeg;base64,'+base64;
 return uri.length<=maxAvatarLength?uri:null;
}
export function ownedCacheUri(uri:string,cacheUri:string){
 // Only remove provider-generated copies inside the app's cache, never the
 // original photo or document in a user's library or cloud drive.
 const root=cacheUri.replace(/\/+$/,'')+'/';
 if(!root.startsWith('file:///')||!uri.startsWith(root)||uri.includes('\\')||uri.includes('?')||uri.includes('#'))return false;
 try{const path=decodeURIComponent(uri.slice(root.length));return !!path&&!path.startsWith('/')&&!path.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\\')||p.includes('%')||/[\x00-\x1f\x7f]/.test(p));}catch{return false}
}
