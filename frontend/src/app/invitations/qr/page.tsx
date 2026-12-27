'use client';
import {useEffect,useState} from 'react';
import InviteQRCode from '@/components/InviteQRCode';
import {PkrEntryBrand} from '@/components/SavedRoleSurface';
export default function InvitationQR(){
 const [url,setUrl]=useState('');
 useEffect(()=>{const token=window.location.hash.slice(1);if(/^[a-f0-9]{64}$/.test(token)){setUrl(window.location.origin+'/invitations/accept/'+token);window.history.replaceState({},'',window.location.pathname)}},[]);
 return <main className="invitation-public-frame"><div className="pkr-invitation-v1"><div className="inv-public"><PkrEntryBrand label="PRIVATE INVITATION QR"/><section className="inv-panel">{url?<><h1>Scan your private invitation</h1><InviteQRCode url={url}/><input readOnly value={url} aria-label="Private invitation link"/><p className="inv-caption">Scanning never grants access automatically. Share only with the intended recipient.</p></>:<p>Open a QR from the invitation centre.</p>}</section></div></div></main>
}
