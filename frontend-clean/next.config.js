// Standalone review application. Never deployed by the existing publisher.
const origin=process.env.NEXT_PUBLIC_API_URL||'http://127.0.0.1:8787';
const allowed=['http://127.0.0.1:8787','http://localhost:8787','https://api-staging.mypkr.app','https://pkr-reloaded-worker-staging.jeemit1.workers.dev'];
if(!allowed.includes(origin))throw Error('Clean workspace is isolated to local or staging API only');
process.env.NEXT_PUBLIC_API_URL=origin;
// Explicit opt-in only after the deployed worker FRONTEND_URL is verified.
const googleReturn=process.env.NEXT_PUBLIC_PKR_GOOGLE_RETURN_ORIGIN||'';
const localReturn=['http://127.0.0.1:3000','http://localhost:3000'];
const stageReturn=['https://staging.mypkr.app','https://pkr-reloaded-frontend-staging.jeemit1.workers.dev'];
if(googleReturn&&!(allowed.slice(0,2).includes(origin)&&localReturn.includes(googleReturn)||allowed.slice(2).includes(origin)&&stageReturn.includes(googleReturn)))throw Error('Google return origin must match the isolated local or staging API environment');
process.env.NEXT_PUBLIC_PKR_GOOGLE_RETURN_ORIGIN=googleReturn;
module.exports={devIndicators:false,async headers(){return [{source:'/dashboard',headers:[{key:'Cache-Control',value:'private, no-store'}]},{source:'/invitations/accept/:token',headers:[{key:'Cache-Control',value:'private, no-store'}]},{source:'/pkr-clean-sw.js',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate'},{key:'Service-Worker-Allowed',value:'/'}]},{source:'/pkr-clean.webmanifest',headers:[{key:'Content-Type',value:'application/manifest+json'},{key:'Cache-Control',value:'no-store, max-age=0'}]},...['/pkr-icon-192.png','/pkr-icon-512.png','/pkr-apple-touch.png'].map(source=>({source,headers:[{key:'Cache-Control',value:'no-store, max-age=0'}]})),{source:'/:path*',headers:[{key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},{key:'Referrer-Policy',value:'no-referrer'}]}]}};
