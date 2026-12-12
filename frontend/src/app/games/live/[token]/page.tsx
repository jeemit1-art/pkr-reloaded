'use client';
import {useParams} from 'next/navigation';
import MemberLiveTable from '@/components/MemberLiveTable';
export default function LivePage(){
 const {token}=useParams<{token:string}>();
 return <MemberLiveTable key={token} token={token}/>;
}
