// Public entry points share the existing invite and host-auth routes. Do not
// forward arbitrary URLs, query strings or credentials into sign-in.
export function parsePublicInvitation(value:string,origin:string):string{
 const input=value.trim();
 if(!input||input.length>2048)throw Error('Paste the personal invitation link your host sent you.');
 let url:URL;
 try{url=new URL(input);}catch{throw Error('Paste the complete PKR invitation link, including https://.');}
 const current=new URL(origin);
 const local=current.hostname==='localhost'||current.hostname==='127.0.0.1';
 if(url.origin!==current.origin||url.username||url.password||(!local&&url.protocol!=='https:'))throw Error('Use an invitation link for this PKR website.');
 if(url.search||url.hash||!/^\/(?:phone-invite|invite)\/[A-Za-z0-9_-]{1,512}\/?$/.test(url.pathname))throw Error('Paste the personal invitation link your host sent you.');
 return url.pathname;
}
export function checkedHostLogin(value:string,origin:string):string{
 const target=new URL(value),current=new URL(origin);
 const local=current.hostname==='localhost'||current.hostname==='127.0.0.1';
 if(target.username||target.password||target.search||target.hash||target.pathname!=='/auth/google')throw Error('Unexpected host authentication route.');
 if(local&&target.origin==='http://localhost:8787')return target.href;
 if(target.protocol!=='https:'||!['pkr-reloaded-worker.jeemit1.workers.dev','pkr-reloaded-worker-staging.jeemit1.workers.dev'].includes(target.hostname)||target.port)throw Error('Host authentication is not configured.');
 if(current.hostname==='mypkr.app'&&target.hostname!=='pkr-reloaded-worker.jeemit1.workers.dev')throw Error('PKR environment mismatch.');
 if(local&&target.hostname!=='pkr-reloaded-worker-staging.jeemit1.workers.dev')throw Error('Local testing must not use production login.');
 return target.href;
}
