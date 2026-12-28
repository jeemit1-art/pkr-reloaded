'use client';
import {useParams} from 'next/navigation';
import {AcceptInvitation} from '../../../private-entry';
import {GoogleReturnGate} from '../../../google-return';
export default function Page(){const {token}=useParams<{token:string}>();return <GoogleReturnGate key={token}><AcceptInvitation key={token} token={token}/></GoogleReturnGate>}
