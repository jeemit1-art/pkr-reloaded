'use client';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {inviteApi} from '@/lib/invitation-api';
import {activeIssuedInvitations,activeReceivedInvitations,verifiedPlayerAccess} from '@/lib/player-financial-view';
import {subscribeClubRefresh} from '@/lib/club-refresh';
export default function PlayerInvitationMetric({roomId,memberId,host,onOpen}:{roomId:string;memberId:string;host:boolean;onOpen:()=>void}){
 const [count,setCount]=useState<number|null>(null),[checking,setChecking]=useState(true);
 useEffect(()=>{let active=true,sequence=0;const refresh=async()=>{const ticket=++sequence;setChecking(true);setCount(null);try{const access=async()=>verifiedPlayerAccess(memberId,roomId,memberId,await api.auth.me(),await api.events.list());const role=await access();if((role==='host')!==host||!(await inviteApi.capabilities()).enabled)throw Error('Invitation access unavailable');const raw=host?await inviteApi.centre(roomId):await inviteApi.inbox();if(await access()!==role)throw Error('Club access changed');if(active&&ticket===sequence)setCount(host?activeIssuedInvitations(raw,roomId):activeReceivedInvitations(raw,roomId,memberId))}catch{if(active&&ticket===sequence)setCount(null)}finally{if(active&&ticket===sequence)setChecking(false)}};void refresh();const off=subscribeClubRefresh(()=>void refresh(),15000);return()=>{active=false;sequence++;off()}},[roomId,memberId,host]);
 return <button type="button" className="btn" data-testid="player-invitation-count" onClick={onOpen}><span>{host?'Active usable invitations':'My active received invitations'} · </span><strong>{checking?'Checking…':count===null?'Unavailable':count}</strong></button>
}
