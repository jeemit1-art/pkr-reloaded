import React,{useEffect,useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Action} from './NativeWorkspace';
import {getMe,getRooms,getRoomDetail,getRoomLedger,getGames} from './api';
import {verifiedPlayerAccess} from './player-financial-view';
import {reviewPaymentExport,paymentExportCsv,type ExportScope} from './batch5-payment-export';
import type {Row} from './payment-workspace';
import {exportPersonalFile} from './batch4-native-export';
import {useTheme} from './theme';
export function NativePaymentExport({selection,rows,disabled}:{selection:ExportScope;rows:Row[];disabled:boolean}){
 const {palette}=useTheme(),[review,setReview]=useState<{signature:string;partial:boolean;count:number}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 const current=useRef({selection,rows,disabled});current.current={selection,rows,disabled};
 async function read(){
  if(!active.current||current.current.disabled)throw Error('Export selection is unavailable.');
  const access=async()=>verifiedPlayerAccess(selection.viewer,selection.roomId,selection.viewer,await getMe(),await getRooms());
  const role=await access();
  if(selection.scope==='club'&&role!=='host'&&role!=='cohost')throw Error('Verified club manager access is required.');
  const [ledger,games,roster]=await Promise.all([getRoomLedger(selection.roomId),getGames(selection.roomId).catch(()=>null),selection.scope==='club'?getRoomDetail(selection.roomId):Promise.resolve(undefined)]);
  if(await access()!==role||!active.current||current.current.disabled||JSON.stringify(selection)!==JSON.stringify(current.current.selection))throw Error('Account, role or selection changed. Export stopped.');
  if(roster&&roster.members.filter(m=>m.id===selection.viewer&&m.role===role).length!==1)throw Error('Club permission changed.');
  return reviewPaymentExport(selection,current.current.rows,ledger,games,roster);
 }
 async function prepare(){
  if(lock.current||disabled||!rows.length)return;lock.current=true;setBusy(true);setNotice('');setReview(null);
  try{const saved=await read();if(active.current)setReview({signature:saved.signature,partial:saved.partial,count:saved.rows.length})}
  catch(e){if(active.current)setNotice(e instanceof Error?e.message:'Saved export unavailable.')}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function save(){
  if(lock.current||disabled||!review)return;lock.current=true;setBusy(true);setNotice('');
  try{const saved=await read();if(saved.signature!==review.signature)throw Error('Saved records changed. Review a fresh export.');
   const csv=paymentExportCsv(selection,saved,new Date().toISOString());
   const verify=async()=>{const fresh=await read();if(fresh.signature!==review.signature)throw Error('Saved records or coverage changed. Export stopped.');};
   const result=await exportPersonalFile(selection.scope==='club'?'pkr-club-payments':'pkr-my-payments','csv',csv,verify);
   if(active.current){setNotice(result);setReview(null)}
  }catch(e){if(active.current){setReview(null);setNotice(e instanceof Error?e.message:'Saved export unavailable.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const note={color:palette.muted,fontSize:13,lineHeight:19} as const;
 return <View style={{gap:8}}>{review?<><Text style={note}>Review {review.count} matching saved records · {selection.scope==='club'?'Club payments':'Your payments'}. Includes the selected filters, not just the first page. Keep the file private. No result tokens, phone numbers or account credentials are exported.</Text>{review.partial&&<Text accessibilityRole="alert" style={note}>History is incomplete or unverified. The file records that limitation; missing amounts are not zero.</Text>}<Action label="Save reviewed payment CSV" disabled={busy||disabled} onPress={()=>void save()}/><Action label="Cancel export" secondary disabled={busy} onPress={()=>setReview(null)}/></>:<Action label={busy?'Checking saved payment records…':'Review filtered payment CSV'} secondary disabled={busy||disabled||!rows.length} onPress={()=>void prepare()}/>}{notice&&<Text accessibilityRole="alert" style={note}>{notice}</Text>}</View>;
}
