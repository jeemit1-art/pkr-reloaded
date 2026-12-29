import React,{useEffect,useState} from 'react';
import {View} from 'react-native';
import {getMe,getRooms,getSession,getGames,getRoomLedger,getLeaders,type Room} from './api';
import {Panel,Action} from './NativeWorkspace';
import {AccountRow,AccountText} from './NativeAccount';
import {currency,verifiedPersonalClubs,verifiedPersonalClubBalance,consolidatedPersonalClubBalance,type PersonalClubBalance} from './records';

type Row={room:Room;balance:PersonalClubBalance|null};
const membershipSignature=(rooms:Room[])=>JSON.stringify(rooms.map(r=>[r.id,r.name,r.role,r.status]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));

/** No cached balances, financial writes, automatic settlement or inferred
 * transfers. Verify account and membership again before exposing any data. */
export function AccountMultiClub({memberId,refreshKey,busy,onOpen}:{memberId:string;refreshKey:number;busy:boolean;onOpen:(id:string)=>void}){
 const [rows,setRows]=useState<Row[]|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[checking,setChecking]=useState(true);
 useEffect(()=>{
  let active=true;setRows(null);setError('');setChecking(true);
  void(async()=>{
   try{
    const session=await getSession();if(!session)throw Error('Restore your signed-in account.');
    const [person,list]=await Promise.all([getMe(),getRooms()]);
    if(person.id!==memberId||await getSession()!==session)throw Error('Your signed-in account changed. Refresh.');
    const clubs=verifiedPersonalClubs(list),result:Row[]=[];
    for(let i=0;i<clubs.length;i+=3){
     if(!active)return;
     const batch=clubs.slice(i,i+3);
     const saved=await Promise.all(batch.map(async room=>{
      try{
       const [games,ledger,leaders]=await Promise.all([getGames(room.id),getRoomLedger(room.id),getLeaders(room.id)]);
       return {room,balance:verifiedPersonalClubBalance(room.id,memberId,games,ledger,leaders)};
      }catch{return {room,balance:null}}
     }));
     result.push(...saved);
    }
    if(!active)return;
    const [current,currentRooms]=await Promise.all([getMe(),getRooms()]);
    if(current.id!==memberId||await getSession()!==session||membershipSignature(verifiedPersonalClubs(currentRooms))!==membershipSignature(clubs))throw Error('Your account or club memberships changed. Refresh.');
    if(active)setRows(result);
   }catch{if(active){setRows(null);setError('Could not verify your current account and club balances. Refresh saved records before using this view.')}}
   finally{if(active)setChecking(false)}
  })();
  return()=>{active=false};
 },[memberId,refreshKey,retry]);
 const total=rows?consolidatedPersonalClubBalance(rows.map(r=>r.balance)):null;
 return <Panel title="My clubs & recorded balances">
  <AccountText>Personal, saved payment records across your verified active memberships. Amounts awaiting receipt are separate. No money is moved by PKR.</AccountText>
  {checking?<AccountText>Checking club memberships and saved balances…</AccountText>:error?<AccountText>{error}</AccountText>:rows?.length?<>
   <AccountRow title="Total to pay"><AccountText>{total?currency(total.payable):'Not fully verified'}</AccountText></AccountRow>
   <AccountRow title="Total to receive"><AccountText>{total?currency(total.receivable):'Not fully verified'}</AccountText></AccountRow>
   <AccountRow title="Awaiting receipt confirmation"><AccountText>{total?currency(total.awaiting):'Not fully verified'}</AccountText></AccountRow>
   {!total&&<AccountText>One or more club records could not be fully verified. No combined total is shown.</AccountText>}
   {rows.map(({room,balance})=><View key={room.id} style={{gap:6}}><AccountRow title={room.name} caption={room.role==='host'?'Host':room.role==='cohost'?'Co-host':'Player'}/>{balance?<AccountText>To pay {currency(balance.payable)} · To receive {currency(balance.receivable)} · Awaiting {currency(balance.awaiting)}</AccountText>:<AccountText>Balance not verified. Review this club's saved payment records.</AccountText>}<Action label={'Open payments for '+room.name} secondary disabled={busy||checking} onPress={()=>onOpen(room.id)}/></View>)}
  </>:<AccountText>No verified active club memberships.</AccountText>}
  <Action label="Refresh club balances" secondary disabled={busy||checking} onPress={()=>setRetry(v=>v+1)}/>
 </Panel>;
}
