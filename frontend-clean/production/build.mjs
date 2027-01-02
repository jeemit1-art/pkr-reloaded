// Credential-free, non-publishable production rehearsal compilation into a separate static
// document. Uses the existing audited frontend Vite/React dependency graph.
import assert from 'node:assert/strict';
import {installDashboardHandoff} from '../staging/install-dashboard-handoff.mjs';
import {readFileSync,writeFileSync,existsSync,copyFileSync,mkdirSync,realpathSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const clean=resolve(dirname(fileURLToPath(import.meta.url)),'..'),front=resolve(clean,'../frontend'),root=join(clean,'production');
assert.equal(realpathSync(process.cwd()),realpathSync(front));
const candidate=process.env.PKR_PRODUCTION_CANDIDATE==='1';
const profile=candidate?'production-candidate':'production-rehearsal';
assert(process.cwd().includes('/pkr-cloudflare-candidate.'+profile+'.'),'Review packaging requires the archived isolated candidate');
assert.equal(process.env.CI,'true');assert.equal(process.env.PKR_CLOUDFLARE_BUILD,'1');assert.equal(process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE,'1');assert(!process.env.PKR_BRANDED_STAGE_BUILD);
if(candidate){assert.equal(process.env.PKR_PRODUCTION_REHEARSAL,undefined);assert.equal(process.env.GITHUB_REPOSITORY,'jeemit1-art/pkr-reloaded');assert.equal(process.env.NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW,'1');}
else{assert.equal(process.env.PKR_PRODUCTION_REHEARSAL,'1');assert.equal(process.env.PKR_PRODUCTION_CANDIDATE,undefined);}
assert.equal(process.env.NEXT_PUBLIC_PKR_ENV,'production');assert.equal(process.env.NEXT_PUBLIC_API_URL,'https://pkr-reloaded-worker.jeemit1.workers.dev');
for(const name of ['CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','VERCEL_TOKEN','STRIPE_SECRET_KEY','JWT_SECRET','GOOGLE_CLIENT_SECRET'])assert(!process.env[name],'Credential-free review build required');
assert(/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||''));
const req=createRequire(join(front,'package.json'));
const lock=JSON.parse(readFileSync(join(front,'package-lock.json'),'utf8'));
for(const [name,version] of [['vite','8.4.6'],['@vitejs/plugin-react','6.4.0'],['react','19.3.1'],['react-dom','19.3.1']])assert.equal(lock.packages['node_modules/'+name].version,version);
const {build}=await import(pathToFileURL(req.resolve('vite')).href),react=(await import(pathToFileURL(req.resolve('@vitejs/plugin-react')) .href)).default;
execFileSync(process.execPath,[join(clean,'scripts/reference-css.cjs')],{cwd:clean,stdio:'inherit'});
const out=join(front,'public/pkr-app');assert(!existsSync(out),'Refusing to overwrite existing staging review assets');
const env={NODE_ENV:'production',NEXT_PUBLIC_API_URL:'https://pkr-reloaded-worker.jeemit1.workers.dev',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:'1',NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW:'1',NEXT_PUBLIC_PKR_GOOGLE_RETURN_ORIGIN:'',NEXT_PUBLIC_PKR_WORKSPACE_COMMIT:process.env.GITHUB_SHA,NEXT_PUBLIC_PKR_WORKSPACE_PROFILE:profile==='production-candidate'?'production':'production-rehearsal'};
for(const key of ['NEXT_PUBLIC_PKR_CLUB_PLANNING_V1','NEXT_PUBLIC_PKR_CLUB_EXTRAS_V1','NEXT_PUBLIC_PKR_FREE_FIRST_GAME_V1'])if(process.env[key]!==undefined){assert(['0','1'].includes(process.env[key]));env[key]=process.env[key]}
await build({configFile:false,root,base:'/pkr-app/',publicDir:false,plugins:[react()],resolve:{alias:[{find:'@domain',replacement:join(front,'src/lib')},{find:'@/lib',replacement:join(front,'src/lib')},...['react','react-dom','date-fns','swr'].map(name=>({find:name,replacement:join(front,'node_modules',name)}))],dedupe:['react','react-dom']},define:{'process.env':JSON.stringify(env)},css:{postcss:{plugins:[]}},build:{outDir:out,emptyOutDir:false,sourcemap:false,assetsInlineLimit:0}});
copyFileSync(join(clean,'public/brand.svg'),join(out,'brand.svg'));
// Never copy the legacy standalone workspace raster into a hosted tab.
const approvedIcon=join(front,'public/brand/pkr-powerplay-icon-v4-192.png');
copyFileSync(approvedIcon,join(out,'icon.png'));
copyFileSync(approvedIcon,join(out,'icon-v3-r2.png')); // compatibility for previously installed tabs
copyFileSync(approvedIcon,join(out,'icon-v4.png'));
assert(readFileSync(join(out,'icon.png')).equals(readFileSync(approvedIcon)));
assert(readFileSync(join(out,'icon-v4.png')).equals(readFileSync(approvedIcon)));
const proof={schema:1,commit:process.env.GITHUB_SHA,environment:candidate?'production':'production-rehearsal',...(candidate?{publicationAuthorised:false}:{publishable:false}),api_origin:env.NEXT_PUBLIC_API_URL,entry:'/pkr-app/index.html',runtime:'actual-clean-workspace',sharedOrigin:true,gameplay:'existing',serviceWorkerMigration:false,billing:false,defaultDashboard:true,manifestStartUrl:'/dashboard'};
writeFileSync(join(out,candidate?'workspace-proof.json':'review-proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
const html=readFileSync(join(out,'index.html'),'utf8');
assert(html.includes('/pkr-app/assets/')&&html.includes('PKR Power Play')&&html.includes('noindex'));
assert(!html.includes('src="/entry.tsx"')&&!html.includes('manifest='));
const headers=join(front,'public/_headers'),old=readFileSync(headers,'utf8');assert(!old.includes('/pkr-app/'));
writeFileSync(headers,old+'\n/pkr-app/*\n  Cache-Control: no-store, max-age=0\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n');
execFileSync(process.execPath,['--experimental-strip-types','--test',join(root,'profile.test.mjs')],{cwd:front,stdio:'inherit'});
installDashboardHandoff(front,join(clean,'staging'),profile);
copyFileSync(join(root,'browser.cjs'),join(front,'tests/pkr-production-workspace.cjs'));
console.log('PASS '+profile+' workspace, reviewed dependency graph and original runtime isolation; no publication approval');
