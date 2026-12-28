'use client';
import {useParams} from 'next/navigation';
import {AcceptInvitation} from '../../../private-entry';
export default function Page(){const {token}=useParams<{token:string}>();return <AcceptInvitation key={token} token={token}/>}
