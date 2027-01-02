'use strict';
// A non-publishing, same-run browser artifact. Never reuse a deployment or
// production rehearsal package. Only fixed, non-sensitive build inputs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const sha=/^[a-f0-9]{40}$/;
function buildIdentity(env,lock,node=process.version){
 if(!sha.test(env.GITHUB_SHA||'')||!/^\d+$/.test(env.GITHUB_RUN_ID||'')||
    !/^\d+$/.test(env.GITHUB_RUN_ATTEMPT||'')||!/^v22\.\d+\.\d+$/.test(node))throw Error('Unverified source or build runtime');
 if(env.NEXT_PUBLIC_API_URL!=='http://127.0.0.1:8787'||env.NEXT_PUBLIC_PKR_GOOGLE_RETURN_ORIGIN!=='http://127.0.0.1:3000'||
    env.NEXT_PUBLIC_PKR_ENV||env.VERCEL_ENV||env.NEXT_PUBLIC_PKR_WORKSPACE_COMMIT||env.NEXT_PUBLIC_PKR_WORKSPACE_PROFILE)throw Error('Wrong synthetic browser build configuration');
 return {schema:1,purpose:'clean-v5-synthetic-regression',source:env.GITHUB_SHA,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,node,
   platform:process.platform,architecture:process.arch,lockSha256:digest(lock),api:'http://127.0.0.1:8787',googleReturn:'http://127.0.0.1:3000'};
}
async function hashFile(file){
 const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');
}
function verifyManifest(actual,expected,archiveHash){
 if(!actual||typeof actual!=='object'||Array.isArray(actual)||!/^[a-f0-9]{64}$/.test(archiveHash))throw Error('Invalid browser artifact manifest');
 const expectedRecord={...expected,archiveSha256:archiveHash};
 if(Object.keys(actual).length!==Object.keys(expectedRecord).length||Object.entries(expectedRecord).some(([k,v])=>actual[k]!==v))throw Error('Stale, altered or wrong-target browser artifact');
}
async function main(){
 const [mode,dir,lockPath]=process.argv.slice(2);
 if(!['write','verify'].includes(mode)||!dir||!lockPath)throw Error('Specify write/verify, artifact directory and lockfile');
 const expected=buildIdentity(process.env,fs.readFileSync(lockPath)),archiveHash=await hashFile(path.join(dir,'build.tar.gz'));
 const file=path.join(dir,'manifest.json');
 if(mode==='write')fs.writeFileSync(file,JSON.stringify({...expected,archiveSha256:archiveHash})+'\n',{flag:'wx'});
 else verifyManifest(JSON.parse(fs.readFileSync(file,'utf8')),expected,archiveHash);
 console.log('PASS exact synthetic browser artifact source, run, dependency lock, environment, runtime and archive integrity');
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={buildIdentity,verifyManifest};
