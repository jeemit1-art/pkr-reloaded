import type {Metadata,Viewport} from 'next';
import localFont from 'next/font/local';
import './workspace.css';
const inter=localFont({src:'./InterVariable.woff2',weight:'100 900',variable:'--workspace-font',display:'swap'});
export const metadata:Metadata={title:'PKR Power Play — Workspace',robots:{index:false,follow:false},referrer:'no-referrer'};
export const viewport:Viewport={width:'device-width',initialScale:1,viewportFit:'cover',themeColor:'#0b0f17'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en-AU" data-theme="dark" className={inter.variable} suppressHydrationWarning><body>{children}</body></html>}
