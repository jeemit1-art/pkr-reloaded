import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Image,Pressable,ActivityIndicator} from 'react-native';
import {profiles,putProfile,getMe,getRoomDetail,nativeRemoveMember,type Room,type RoomMember} from './api';
import {avatars,sameProfile,type Profile} from './club-tools';
import {checkedRoom,memberProfile,cleanProfile,sameProfileFields,checkRemoval} from './native-player-admin';
import {ResultsWorkspace,Action} from './NativeWorkspace';
import {pickProfileAvatar} from './native-source-pickers';

export function MemberCard({room,member,viewer,refreshKey,detailsOnly=false,onRosterChanged}:{room:Room;member:RoomMember;viewer:string;refreshKey:number;detailsOnly?:boolean;onRosterChanged?:()=>void}){
 const {palette}=useTheme();

 const manager=room.role==='host'||room.role==='cohost',editable=manager||viewer===member.id;
 const [saved,setSaved]=useState<Profile>(),[draft,setDraft]=useState<Profile>(),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 const [editing,setEditing]=useState(false),[removing,setRemoving]=useState(false),[confirmed,setConfirmed]=useState(false),[removed,setRemoved]=useState(false);
 const canRemove=room.role==='host'&&viewer!==member.id&&member.role!=='host'&&!detailsOnly;
 const live=useRef(false),lock=useRef(false);
 async function access(){const [r,me]=await Promise.all([getRoomDetail(room.id),getMe()]);const a=checkedRoom(r,me,room.id,viewer);if(!a.room.members.some(m=>m.id===member.id&&m.role===member.role)||a.manager!==manager)throw Error('Saved membership changed. Return to the player directory.');return a}
 async function read(){const a=await access(),list=await profiles(room.id);return memberProfile(list.profiles,viewer,a.manager,member.id)}
 async function remove(){if(!canRemove||!removing||!confirmed||lock.current)return;lock.current=true;setBusy(true);setNote('');try{const a=await access();checkRemoval(a.room,viewer,member);if(!live.current)return;const ack=await nativeRemoveMember(room.id,member.id);const [r,me]=await Promise.all([getRoomDetail(room.id),getMe()]);const after=checkedRoom(r,me,room.id,viewer);if(!ack.ok||after.role!=='host'||after.room.members.some(m=>m.id===member.id))throw Error('Membership removal was not verified.');if(live.current){setRemoved(true);setSaved(undefined);setDraft(undefined);setNote('Club membership removed and verified. Historical records remain unchanged. Separate guest access may need review.');onRosterChanged?.()}}catch(e){if(live.current){setSaved(undefined);setDraft(undefined);setNote((e instanceof Error?e.message:'Membership removal unverified.')+' Refresh the directory before retrying.')}}finally{lock.current=false;if(live.current){setBusy(false);setRemoving(false);setConfirmed(false)}}}
 async function choosePhoto(){
  if(!editable||!editing||!saved||!draft||lock.current||removed)return;
  lock.current=true;setBusy(true);setNote('');
  try{
   await access();if(!live.current)return;
   const avatar=await pickProfileAvatar();
   if(!avatar||!live.current)return;
   // The picker may remain open while membership or the saved profile changes.
   const current=await read();if(!sameProfile(saved,current))throw Error('Saved profile changed while selecting the photo. Reload before editing.');
   if(live.current){setDraft(d=>d?{...d,avatar_data:avatar,avatar_emoji:null}:d);setNote('Photo prepared locally. Review and save the club profile to apply it.')}
  }catch(e){if(live.current)setNote(e instanceof Error?e.message:'Photo selection unavailable.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function update(save:boolean){
  if(lock.current)return;
  lock.current=true;setBusy(true);setNote('');
  try{
   let current=await read();
   if(!live.current)return;
   if(save&&editable&&draft&&saved){
    if(!sameProfile(saved,current))throw Error('Another device changed this profile. Reload before editing.');
    const next=cleanProfile(draft,member.id,manager);
    if(sameProfileFields(next,current))throw Error('No profile details changed.');
    const a=await access();if(!a.manager&&viewer!==member.id)throw Error('Profile editing permission changed.');
    if(!live.current)return;
    const reply=await putProfile(room.id,next);
    if(!reply.ok||!reply.profile||!sameProfileFields(next,reply.profile))throw Error('Profile update acknowledgement unconfirmed.');
    current=await read();
    if(!sameProfileFields(next,current)||current.updated_at<=saved.updated_at)throw Error('Saved profile differs. Reload before editing.');
    setNote('Profile saved.');
   }
   if(live.current){setSaved(current);setDraft(current);setEditing(false);setRemoving(false);setConfirmed(false)}
  }catch(e){setSaved(undefined);setDraft(undefined);setEditing(false);setNote(e instanceof Error?e.message:'Profile unavailable.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 useEffect(()=>{live.current=true;void update(false);return()=>{live.current=false}},[]);
 function field(key:'screen_name'|'phone'|'private_notes',label:string,maxLength:number){
  return <View style={{gap:4}}><Text style={{color:palette.muted}}>{label}</Text><TextInput accessibilityLabel={label} maxLength={maxLength} editable={!busy}
   keyboardType={key==='phone'?'phone-pad':'default'} value={draft?.[key]??''} onChangeText={v=>setDraft(p=>p?{...p,[key]:v}:p)}
   style={{color:palette.ink,padding:10,minHeight:46,borderRadius:10,borderColor:palette.line,borderWidth:1}}/></View>
 }
 return <View style={{gap:10}}>
  {busy&&<ActivityIndicator/>}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
  {!saved&&!busy&&!removed&&<Action label="Reload profile" secondary onPress={()=>void update(false)}/>}
  {!removed&&!editing&&!detailsOnly&&<ResultsWorkspace key={room.id+':'+member.id} roomId={room.id} memberId={member.id} refreshKey={refreshKey} player={saved?.screen_name||member.name} identity={{viewerId:viewer,club:room.name,canReviewSettlements:manager,role:member.role==='host'?'Host':member.role==='cohost'?'Co-host':'Player',avatarUrl:saved?.avatar_data||(!saved?.avatar_emoji?member.avatar_url:null),avatarEmoji:saved?.avatar_emoji}}/>}
  {detailsOnly&&!editing&&saved&&<View style={{gap:12}}><View style={{flexDirection:'row',alignItems:'center',gap:12}}>{saved.avatar_data?<Image source={{uri:saved.avatar_data}} style={{width:48,height:48,borderRadius:24}}/>:saved.avatar_emoji?<Text style={{fontSize:32}}>{saved.avatar_emoji}</Text>:null}<View style={{flex:1}}><Text style={{color:palette.ink,fontSize:16,fontWeight:'700'}}>{saved.screen_name||member.name}</Text><Text style={{color:palette.muted,fontSize:12}}>Screen name · {room.name}</Text></View></View><Text style={{color:palette.muted}}>Contact preference: {saved.preferred_contact==='none'?'None selected':saved.preferred_contact==='whatsapp'?'WhatsApp':saved.preferred_contact.toUpperCase()}</Text><Text style={{color:palette.muted}}>Your original linked player identity and game records are unchanged.</Text></View>}
  {editable&&saved&&draft&&!removing&&!removed&&(editing?<View style={{gap:10}}>
   <Text style={{color:palette.muted}}>Changes here apply to {room.name} only. Your personal account, other clubs and original saved player identity are unchanged.</Text>
   {field('screen_name','Club screen name',40)}<Text style={{color:palette.muted}}>Screen name and avatar are visible to members of this club.</Text>
   <Text style={{color:palette.muted}}>Choose a photo from this device or select a preset. Photos are reduced locally before an explicit profile save.</Text>
   {!!draft.avatar_data&&<Image source={{uri:draft.avatar_data}} style={{width:88,height:88,borderRadius:44}} accessibilityLabel="Unsaved profile photo preview"/>}
   <Action label="Choose profile photo" secondary disabled={busy} onPress={()=>void choosePhoto()}/>
   <View style={{flexDirection:'row',flexWrap:'wrap'}}>{avatars.map(a=><Pressable key={a} disabled={busy} accessibilityRole="button" accessibilityLabel={'Avatar '+a} accessibilityState={{selected:draft.avatar_emoji===a}} onPress={()=>setDraft({...draft,avatar_data:null,avatar_emoji:a})} style={{padding:10,backgroundColor:draft.avatar_emoji===a?palette.accent:palette.bg}}><Text style={{fontSize:23}}>{a}</Text></Pressable>)}</View>
   <Action label="Use default avatar" secondary disabled={busy} onPress={()=>setDraft({...draft,avatar_data:null,avatar_emoji:null})}/>
   {field('phone','Mobile · visible to this member and club managers',25)}
   <Text style={{color:palette.muted}}>Preferred contact method</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{['none','whatsapp','sms','email'].map(c=><Action key={c} label={c==='whatsapp'?'WhatsApp':c==='sms'?'SMS':c} secondary={draft.preferred_contact!==c} disabled={busy} onPress={()=>setDraft({...draft,preferred_contact:c})}/>)}</View>
   {manager&&!detailsOnly&&<>{field('private_notes','Host and co-host notes',500)}<Text style={{color:palette.muted}}>Only authorised club hosts and co-hosts can read these notes. Do not include sensitive personal information.</Text></>}
   <Action label="Save club profile" disabled={busy} onPress={()=>void update(true)}/>
   <Action label="Cancel" secondary disabled={busy} onPress={()=>{setDraft(saved);setEditing(false)}}/>
  </View>:<Action label="Edit club profile" secondary disabled={busy} onPress={()=>setEditing(true)}/>)}
  {canRemove&&saved&&!editing&&!removed&&<View style={{gap:8}}>{removing?<><Text style={{color:palette.ink}}>Remove {member.name} ({member.id}) from this club? This does not delete their saved results or verify separate guest access.</Text><Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed,disabled:busy}} disabled={busy} onPress={()=>setConfirmed(v=>!v)} style={{minHeight:44,justifyContent:'center'}}><Text style={{color:palette.ink}}>{confirmed?'✓ ':'□ '}I reviewed the exact member account.</Text></Pressable><Action label="Confirm membership removal" disabled={busy||!confirmed} onPress={()=>void remove()}/><Action label="Cancel removal" secondary disabled={busy} onPress={()=>{setRemoving(false);setConfirmed(false)}}/></>:<Action label="Review membership removal" secondary disabled={busy} onPress={()=>{setRemoving(true);setConfirmed(false)}}/>}</View>}
 </View>
}
