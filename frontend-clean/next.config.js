// Standalone review application. Never deployed by the existing publisher.
const origin=process.env.NEXT_PUBLIC_API_URL||'http://127.0.0.1:8787';
const allowed=['http://127.0.0.1:8787','http://localhost:8787','https://api-staging.mypkr.app','https://pkr-reloaded-worker-staging.jeemit1.workers.dev'];
if(!allowed.includes(origin))throw Error('Clean workspace is isolated to local or staging API only');
process.env.NEXT_PUBLIC_API_URL=origin;
module.exports={devIndicators:false,async headers(){return [{source:'/pkr-clean-sw.js',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate'},{key:'Service-Worker-Allowed',value:'/'}]},{source:'/pkr-clean.webmanifest',headers:[{key:'Content-Type',value:'application/manifest+json'},{key:'Cache-Control',value:'no-cache'}]},{source:'/:path*',headers:[{key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},{key:'Referrer-Policy',value:'no-referrer'}]}]}};
