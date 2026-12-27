import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Image,Pressable,ActivityIndicator} from 'react-native';
import {profiles,putProfile,type Room,type RoomMember} from './api';
import {avatars,unpackProfile,sameProfile,type Profile} from './club-tools';
import {ResultsWorkspace,Action} from './NativeWorkspace';

export function MemberCard({room,member,viewer,refreshKey,detailsOnly=false}:{room:Room;member:RoomMember;viewer:string;refreshKey:number;detailsOnly?:boolean}){
 const {palette}=useTheme();

 const manager=room.role==='host'||room.role==='cohost',editable=manager||viewer===member.id;
 const [saved,setSaved]=useState<Profile>(),[draft,setDraft]=useState<Profile>(),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 const [editing,setEditing]=useState(false);
 const live=useRef(false),lock=useRef(false);
 async function read(){return unpackProfile((await profiles(room.id)).profiles,member.id)}
 async function update(save:boolean){
  if(lock.current)return;
  lock.current=true;setBusy(true);setNote('');
  try{
   let current=await read();
   if(!live.current)return;
   if(save&&editable&&draft&&saved){
    if(!sameProfile(saved,current))throw Error('Another device changed this profile. Reload before editing.');
    const reply=await putProfile(room.id,draft);
    if(!reply.ok||reply.profile.profile_key!==saved.profile_key)throw Error('Profile update unconfirmed.');
    current=await read();
    if(!sameProfile({...reply.profile,updated_at:current.updated_at},current))throw Error('Saved profile differs. Reload before editing.');
    setNote('Profile saved.');
   }
   setSaved(current);setDraft(current);setEditing(false);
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
  {!saved&&!busy&&<Action label="Reload profile" secondary onPress={()=>void update(false)}/>}
  {!editing&&!detailsOnly&&<ResultsWorkspace key={room.id+':'+member.id} roomId={room.id} memberId={member.id} refreshKey={refreshKey} player={saved?.screen_name||member.name} identity={{viewerId:viewer,club:room.name,role:member.role==='host'?'Host':member.role==='cohost'?'Co-host':'Player',avatarUrl:saved?.avatar_data||(!saved?.avatar_emoji?member.avatar_url:null),avatarEmoji:saved?.avatar_emoji}}/>}
  {detailsOnly&&!editing&&saved&&<View style={{gap:12}}><View style={{flexDirection:'row',alignItems:'center',gap:12}}>{saved.avatar_data?<Image source={{uri:saved.avatar_data}} style={{width:48,height:48,borderRadius:24}}/>:saved.avatar_emoji?<Text style={{fontSize:32}}>{saved.avatar_emoji}</Text>:null}<View style={{flex:1}}><Text style={{color:palette.ink,fontSize:16,fontWeight:'700'}}>{saved.screen_name||member.name}</Text><Text style={{color:palette.muted,fontSize:12}}>Screen name · {room.name}</Text></View></View><Text style={{color:palette.muted}}>Contact preference: {saved.preferred_contact==='none'?'None selected':saved.preferred_contact==='whatsapp'?'WhatsApp':saved.preferred_contact.toUpperCase()}</Text><Text style={{color:palette.muted}}>Your original linked player identity and game records are unchanged.</Text></View>}
  {editable&&saved&&draft&&(editing?<View style={{gap:10}}>
   {field('screen_name','Club screen name',40)}
   <Text style={{color:palette.muted}}>Select a preset to replace your current avatar.</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap'}}>{avatars.map(a=><Pressable key={a} disabled={busy} accessibilityRole="button" accessibilityLabel={'Avatar '+a} accessibilityState={{selected:draft.avatar_emoji===a}} onPress={()=>setDraft({...draft,avatar_data:null,avatar_emoji:a})} style={{padding:10,backgroundColor:draft.avatar_emoji===a?palette.accent:palette.bg}}><Text style={{fontSize:23}}>{a}</Text></Pressable>)}</View>
   {detailsOnly&&<Action label="Use default avatar" secondary disabled={busy} onPress={()=>setDraft({...draft,avatar_data:null,avatar_emoji:null})}/>}
   {field('phone','Mobile · visible to this member and club managers',25)}
   <Text style={{color:palette.muted}}>Preferred contact method</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{['none','whatsapp','sms','email'].map(c=><Action key={c} label={c==='whatsapp'?'WhatsApp':c==='sms'?'SMS':c} secondary={draft.preferred_contact!==c} disabled={busy} onPress={()=>setDraft({...draft,preferred_contact:c})}/>)}</View>
   {manager&&!detailsOnly&&field('private_notes','Host and co-host notes',500)}
   <Action label="Save club profile" disabled={busy} onPress={()=>void update(true)}/>
   <Action label="Cancel" secondary disabled={busy} onPress={()=>{setDraft(saved);setEditing(false)}}/>
  </View>:<Action label="Edit club profile" secondary disabled={busy} onPress={()=>setEditing(true)}/>)}
 </View>
}
