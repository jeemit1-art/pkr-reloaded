'use client';
import {useParams} from 'next/navigation';
import {PhoneRecovery} from '../../phone-recovery';
export default function Page(){const {token}=useParams<{token:string}>();return <PhoneRecovery key={token} token={token}/>}
