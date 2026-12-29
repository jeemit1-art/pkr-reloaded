'use strict';
// Public staging endpoints only. Use the same fetch transport as hosted
// application acceptance; never forward credentials or follow redirects.
const assert=require('node:assert/strict');
const ENDPOINTS=Object.freeze({
 'frontend-proof':{url:'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev/release-proof.json',limit:4096},
 'api-health':{url:'https://pkr-reloaded-worker-staging.jeemit1.workers.dev/health',limit:32768},
 'branded-worker-proof':{url:'https://pkr-reloaded-frontend-branded-staging.jeemit1.workers.dev/release-proof.json',limit:4096},
 'branded-frontend-proof':{url:'https://staging.mypkr.app/release-proof.json',limit:4096},
 'branded-api-health':{url:'https://api-staging.mypkr.app/health',limit:32768},
});
async function readPublicStageJson(kind,read=fetch){
 assert(Object.hasOwn(ENDPOINTS,kind),'Unknown public staging check');
 const {url,limit}=ENDPOINTS[kind];
 const response=await read(url,{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
 if(response.status!==200){await response.body?.cancel();return {status:response.status};}
 assert.match(response.headers.get('content-type')||'',/^application\/json(?:\s*;|\s*$)/i,'Expected public JSON');
 const cacheControl=response.headers.get('cache-control')||'';
 assert(cacheControl.length<=1024,'Unexpected cache header size');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;assert(size<=limit,'Public JSON too large');chunks.push(Buffer.from(value));}
 }finally{await reader.cancel();reader.releaseLock();}
 const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 assert(body&&typeof body==='object'&&!Array.isArray(body),'Invalid public JSON');
 return {status:200,cacheControl,body};
}
if(require.main===module){
 (async()=>{assert.equal(process.argv.length,3);const result=await readPublicStageJson(process.argv[2]);process.stdout.write(JSON.stringify(result)+'\n');})().catch(()=>{console.error('Public staging check failed without credentials or response details.');process.exitCode=1;});
}
module.exports={readPublicStageJson};
