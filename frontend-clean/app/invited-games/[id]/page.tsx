'use client';
import {useParams} from 'next/navigation';
import {GuestGame} from '../../private-entry';
export default function Page(){const {id}=useParams<{id:string}>();return <GuestGame key={id} id={id}/>}
