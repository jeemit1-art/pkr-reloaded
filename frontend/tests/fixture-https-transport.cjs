'use strict';
// Real browser HTTPS/CORS against fictional data only. The CONNECT proxy
// has no Internet forwarding path: its sole upstream is this loopback server.
// No production or staging server receives any of these fixture requests.
const assert=require('node:assert/strict');
const http=require('node:http'),https=require('node:https'),net=require('node:net');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const allowedMethods=new Set(['GET','PUT','POST']);
const allowedHeaders=new Set(['content-type','authorization']);
function listen(server){return new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',fail);ok()})})}
function closeServer(server,sockets){return new Promise(ok=>{for(const socket of sockets)socket.destroy();server.close(()=>ok())})}
async function startFixtureTransport({base,api,frontendOrigin,resolve,onFailure=()=>{}}){
 const origin=new URL(base),target=new URL(api);
 assert.equal(origin.origin,base);
 const front=frontendOrigin?new URL(frontendOrigin):null;
 if(front){
  assert.equal(front.origin,frontendOrigin);assert.equal(front.protocol,'http:');assert.equal(front.hostname,'127.0.0.1');assert(!front.username&&!front.password);
  assert.equal(base,api==='https://api-staging.mypkr.app'?'https://staging.mypkr.app':'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev','Only the exact isolated stage pair is permitted');
 }else{assert.equal(origin.hostname,'127.0.0.1');assert.equal(origin.protocol,'http:');}
 assert.equal(target.origin,api);assert.equal(target.protocol,'https:');
 assert(['api-staging.mypkr.app','pkr-reloaded-worker-staging.jeemit1.workers.dev'].includes(target.hostname),'Only the two reviewed fictional staging API identities are allowed');
 assert(!target.port&&!target.username&&!target.password);
 const privateDir=fs.mkdtempSync(path.join(os.tmpdir(),'pkr-fictional-tls-'));
 const key=path.join(privateDir,'key.pem'),cert=path.join(privateDir,'cert.pem');
 const sockets=new Set(),proxySockets=new Set(),pending=new Set();let tls,proxy,closed=false,served=0,preflights=0,activity=Date.now();
 const names=[target.hostname,...(front?[origin.hostname]:[])];
 const allowedTunnels=new Set(names.map(n=>n+':443'));
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
   '-subj','/CN='+target.hostname,'-addext','subjectAltName='+names.map(n=>'DNS:'+n).join(','),
   '-keyout',key,'-out',cert],{stdio:'ignore',timeout:15000});
  fs.chmodSync(key,0o600);
  tls=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(req,res)=>{
   // Both reviewed HTTPS names terminate locally. Forward only to the compiled
   // loopback Worker, never the external staging or production website.
   if(front&&req.headers.host===origin.host){
    if(!req.url?.startsWith('/')||req.url.startsWith('//')||!['GET','HEAD'].includes(req.method)){onFailure(Error('Unexpected synthetic frontend request'));res.writeHead(403).end();return;}
    const h={'accept':req.headers.accept||'*/*','accept-encoding':'identity','user-agent':req.headers['user-agent']||'PKR fixture'};
    for(const n of ['rsc','next-router-state-tree','next-url','next-router-prefetch','next-router-segment-prefetch','x-nextjs-data','cache-control'])if(typeof req.headers[n]==='string')h[n]=req.headers[n];
    const u=http.request(new URL(front.origin+req.url),{method:req.method,headers:h},reply=>{
     const headers={...reply.headers};delete headers.connection;delete headers['transfer-encoding'];delete headers['keep-alive'];
     if(headers.location?.startsWith(front.origin+'/'))headers.location=base+headers.location.slice(front.origin.length);
     res.writeHead(reply.statusCode,headers);reply.pipe(res);
    });
    u.on('error',e=>{if(!res.destroyed&&!res.writableEnded){onFailure(Error('Compiled loopback frontend request failed: '+e.code));if(!res.headersSent)res.writeHead(502);res.end()}});res.on('close',()=>u.destroy());u.end();return;
   }
   const ticket={method:req.method,path:(req.url||'').split('?')[0]};pending.add(ticket);activity=Date.now();
   const settled=()=>{if(pending.delete(ticket))activity=Date.now()};res.once('finish',settled);res.once('close',settled);
   const cors={'access-control-allow-origin':base,'access-control-allow-credentials':'true',
    'access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,PUT,POST,OPTIONS',
    'cache-control':'no-store',vary:'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'};
   try{
    const url=new URL(req.url,api);
    assert.equal(url.origin,api,'Fixture target escaped the reviewed origin');
    assert.equal(req.headers.host,target.host,'Unexpected fixture host');
    assert.equal(req.headers.origin,base,'Unexpected CORS origin');
    if(req.method==='OPTIONS'){
     assert(allowedMethods.has(req.headers['access-control-request-method']),'Unexpected CORS method');
     assert(String(req.headers['access-control-request-headers']||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean).every(x=>allowedHeaders.has(x)),'Unexpected CORS header');
     preflights++;res.writeHead(204,cors);res.end();return;
    }
    assert(allowedMethods.has(req.method),'Unexpected synthetic API method');
    const parts=[];let bytes=0;
    for await(const part of req){bytes+=part.length;assert(bytes<=65536,'Oversized synthetic request');parts.push(part)}
    const body=bytes?Buffer.concat(parts).toString('utf8'):null;
    const data=await resolve(url,req.method,body,req.headers);
    const payload=Buffer.from(JSON.stringify(data));
    served++;
    if(!res.destroyed){res.writeHead(data.code==='INVITATIONS_NOT_READY'?503:data.error?404:200,
     {...cors,'content-type':'application/json','content-length':payload.length});res.end(payload);}
   }catch(error){
    // A deliberate browser document teardown may close a request body
    // stream. Do not treat a closed stream as a fixture assertion failure.
    if(!req.aborted&&!res.destroyed){onFailure(error);res.writeHead(500,cors);res.end();}
    else if(error?.code!=='ECONNRESET'&&error?.code!=='ERR_STREAM_PREMATURE_CLOSE')onFailure(error);
   }
  });
  // Stable local connections, and the real Worker's default preflight lifetime.
  tls.keepAliveTimeout=60000;tls.headersTimeout=65000;
  tls.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));socket.on('error',()=>{})});
  await listen(tls);
  proxy=http.createServer((req,res)=>{res.writeHead(403);res.end('External forwarding is disabled')});
  proxy.on('connection',socket=>{proxySockets.add(socket);socket.once('close',()=>proxySockets.delete(socket));socket.on('error',()=>{})});
  proxy.on('connect',(req,downstream,head)=>{
   if(!allowedTunnels.has(req.url)){downstream.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
   // Never resolve or connect to the supplied hostname. Local TLS only.
   const upstream=net.connect(tls.address().port,'127.0.0.1');
   sockets.add(upstream);upstream.once('close',()=>sockets.delete(upstream));
   const end=()=>{upstream.destroy();downstream.destroy()};
   downstream.once('error',end);upstream.once('error',end);
   downstream.once('close',()=>upstream.destroy());upstream.once('close',()=>downstream.destroy());
   upstream.once('connect',()=>{
    downstream.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if(head.length)upstream.write(head);
    downstream.pipe(upstream);upstream.pipe(downstream);
   });
  });
  await listen(proxy);
  return {proxy:{server:'http://127.0.0.1:'+proxy.address().port,bypass:'127.0.0.1,localhost'},
   counts:()=>({served,preflights}),
   activity:()=>({pending:[...pending],changed:activity}),
   async close(){if(closed)return;closed=true;await closeServer(proxy,proxySockets);await closeServer(tls,sockets);fs.rmSync(privateDir,{recursive:true,force:true})}};
 }catch(error){
  for(const socket of [...sockets,...proxySockets])socket.destroy();
  if(proxy?.listening)await closeServer(proxy,proxySockets);
  if(tls?.listening)await closeServer(tls,sockets);
  fs.rmSync(privateDir,{recursive:true,force:true});throw error;
 }
}
async function selfTest(){
 const base='http://127.0.0.1:3000',api='https://api-staging.mypkr.app',host=new URL(api).hostname;
 const problems=[];
 const transport=await startFixtureTransport({base,api,onFailure:e=>problems.push(e.message),
  resolve:(url,method,body)=>{assert.equal(url.pathname,'/auth/me');assert.equal(method,'GET');assert.equal(body,null);return {id:'fictional-user'}}});
 const proxy=new URL(transport.proxy.server);
 function connect(destination){return new Promise((resolve,reject)=>{
  const q=http.request({hostname:proxy.hostname,port:proxy.port,method:'CONNECT',path:destination});
  q.once('error',reject);q.setTimeout(5000,()=>q.destroy(Error('Test tunnel timeout')));
  q.once('connect',(response,socket,head)=>resolve({status:response.statusCode,socket,head}));q.end();
 })}
 async function request(method,headers={}){
  const {status,socket,head}=await connect(host+':443');
  assert.equal(status,200);assert.equal(head.length,0);
  return new Promise((ok,fail)=>{
   const wire=require('node:tls').connect({socket,servername:host,rejectUnauthorized:false});
   const parts=[];wire.setTimeout(5000,()=>wire.destroy(Error('Fictional TLS timeout')));
   wire.once('error',fail);wire.on('data',x=>parts.push(x));
   wire.once('end',()=>ok(Buffer.concat(parts).toString('utf8')));
   wire.once('secureConnect',()=>wire.write(method+' /auth/me HTTP/1.1\r\nHost: '+host+'\r\nConnection: close\r\n'+
    Object.entries({Origin:base,...headers}).map(([k,v])=>k+': '+v+'\r\n').join('')+'\r\n'));
  });
 }
 try{
  for(const target of ['mypkr.app:443','api.mypkr.app:443','example.com:443','127.0.0.1:443',host+':80']){
   const denied=await connect(target);denied.socket.destroy();assert.equal(denied.status,403);
  }
  const preflight=await request('OPTIONS',{'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization, content-type'});
  assert.match(preflight,/^HTTP\/1\.1 204 /);assert.match(preflight,/access-control-allow-origin: http:\/\/127\.0\.0\.1:3000/i);
  assert.match(preflight,/access-control-allow-credentials: true/i);assert.equal(preflight.split('\r\n\r\n')[1],'');
  const body=await request('GET',{Authorization:'Bearer fictional'});
  assert.match(body,/^HTTP\/1\.1 200 /);assert.match(body,/\{"id":"fictional-user"\}/);
  const badOrigin=await request('GET',{Origin:'https://example.invalid'});assert.match(badOrigin,/^HTTP\/1\.1 500 /);
  const badHeader=await request('OPTIONS',{'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'x-unreviewed'});assert.match(badHeader,/^HTTP\/1\.1 500 /);
  assert.deepEqual(transport.counts(),{served:1,preflights:1});
  assert.equal(problems.length,2);
  console.log('PASS isolated TLS, exact CORS preflight, fictional API and denied external/production proxy routes');
 }finally{await transport.close()}
}
if(require.main===module)selfTest().catch(error=>{console.error(error);process.exitCode=1});
module.exports={startFixtureTransport};
