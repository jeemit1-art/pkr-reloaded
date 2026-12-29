// Apply a narrowly reviewed insertion to the ORIGINAL dashboard only inside
// the branded staging archive; verify that original auth and code exchange,
// existing PWA manifest, service worker and protected routes remain unchanged.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
export function installDashboardHandoff(front,root,profile='staging'){
 assert.equal(process.env.CI,'true');
 if(profile==='staging'){assert.equal(process.env.PKR_BRANDED_STAGE_BUILD,'1');assert.equal(process.env.NEXT_PUBLIC_PKR_ENV,'staging');assert.equal(process.env.NEXT_PUBLIC_API_URL,'https://api-staging.mypkr.app');assert(!process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE)}
 else{assert(['production-rehearsal','production-candidate'].includes(profile));if(profile==='production-candidate'){assert.equal(process.env.PKR_PRODUCTION_CANDIDATE,'1');assert.equal(process.env.PKR_PRODUCTION_REHEARSAL,undefined);assert.equal(process.env.GITHUB_REPOSITORY,'jeemit1-art/pkr-reloaded');}else{assert.equal(process.env.PKR_PRODUCTION_REHEARSAL,'1');assert.equal(process.env.PKR_PRODUCTION_CANDIDATE,undefined);}assert.equal(process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE,'1');assert.equal(process.env.NEXT_PUBLIC_PKR_ENV,'production');assert.equal(process.env.NEXT_PUBLIC_API_URL,'https://pkr-reloaded-worker.jeemit1.workers.dev');assert(!process.env.PKR_BRANDED_STAGE_BUILD)}
 assert(front.includes('/pkr-cloudflare-candidate.'));
 const module=join(front,'src/lib/pkr-staging-handoff.ts'),file=join(front,'src/app/dashboard/page.tsx');
 assert(!existsSync(module));
 const manifest=JSON.parse(readFileSync(join(front,'public/manifest.json'),'utf8'));
 assert.equal(manifest.id,'/dashboard');assert.equal(manifest.start_url,'/dashboard');assert.equal(manifest.scope,'/');
 const original=readFileSync(file,'utf8');
 const parts=[
  ["import {takePlanIntent,returnKind,withoutQueryKeys} from '@/lib/billing-journey';","\nimport {captureDashboardEntry,verifiedDashboardTarget} from '@/lib/pkr-staging-handoff';"],
  ["    async function init() {","\n      const initialWorkspaceEntry=captureDashboardEntry();"],
  ["        void ensureApprovedDevice().catch(()=>{});",`\n        const handoff=verifiedDashboardTarget(initialWorkspaceEntry,u,e,captureDashboardEntry());
        if(handoff&&getToken()){
          const accountToken=getToken();
          // Preserve original device approval. Never forward a bearer or
          // login code in a URL; use the same origin's existing session.
          await Promise.race([ensureApprovedDevice().catch(()=>false),new Promise(resolve=>window.setTimeout(resolve,1800))]);
          if(getToken()===accountToken&&verifiedDashboardTarget(initialWorkspaceEntry,u,e,captureDashboardEntry())===handoff){
            window.location.replace(handoff);return;
          }
        }`]
 ];
 let patched=original;
 for(const [anchor,addition] of parts){assert.equal(patched.split(anchor).length,2,'Unexpected original dashboard contract');patched=patched.replace(anchor,()=>anchor+addition);}
 let reverted=patched;for(const [anchor,addition] of parts)reverted=reverted.replace(anchor+addition,()=>anchor);
 assert.equal(reverted,original,'Unexpected change to original dashboard');
 copyFileSync(join(root,'dashboard-handoff.ts'),module);writeFileSync(file,patched);
 console.log('PASS exact '+profile+' dashboard handoff; original auth, manifest and gameplay preserved');
}
