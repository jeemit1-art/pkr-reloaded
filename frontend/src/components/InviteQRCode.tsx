'use client';
import {useMemo} from 'react';
import {inviteQr} from '@/lib/invitation-qr';
export default function InviteQRCode({url}:{url:string}){
 const matrix=useMemo(()=>{try{return inviteQr(url)}catch{return null}},[url]);
 if(!matrix)return <p role="status">QR image unavailable. Copy the invitation link instead.</p>;
 const path=matrix.flatMap((r,y)=>r.map((v,x)=>v?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
 return <div style={{display:'flex',justifyContent:'center'}} aria-label="QR code for private PKR invitation"><svg role="img" aria-label="Scan private invitation link" viewBox="0 0 57 57" width="228" height="228" style={{background:'#fff',maxWidth:'100%',height:'auto'}} shapeRendering="crispEdges"><rect width="57" height="57" fill="#fff"/><path d={path} fill="#000"/></svg></div>;
}
