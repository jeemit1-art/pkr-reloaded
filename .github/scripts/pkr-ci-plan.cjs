'use strict';
// CI scheduling only. Never authorises deployment or selects a production credential.
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const SHA=/^[0-9a-f]{40}$/;
const release='refs/heads/release/pkr-store-beta-preflight-20261211';
const requestPath='.github/pkr-branded-frontend-update.json';
const shards=[
 {name:'gameplay',suites:'room-player-merge reference-seat-sizes seat-table-experience dense-seat-layout'},
 {name:'access-and-layout',suites:'app-experience member-access-guidance unified-player-access room-member-profiles single-header-responsive commercial-journey-browser'},
 {name:'appearance-and-updates',suites:'private-club-browser game-night-polish app-release-updates swipe-data-windows casino-browser shared-player-avatars scheduled-game-start-browser'},
 {name:'all-viewports',suites:'viewport-smoke games-payments-full-width payments-redesign-browser'},
 {name:'dashboard-overflow',suites:'dashboard-overflow'},
 {name:'batch3-usability',suites:'batch3-usability'},
 {name:'design-primary',suites:'tab-contrast five-page-workspace flat-standings games-archive editorial-games-browser clubhouse-route-browser'},
 {name:'smart-host',suites:'smart-host-browser'},
 {name:'design-secondary',suites:'invitation-desk organised-service-workspaces full-home-light light-appearance-audit friendly-install-guide'},
];
const v5=[
 {name:'v5-players',suites:'players-workspace-browser room-member-profiles room-player-merge'},
 {name:'v5-account',suites:'v5-account-and-notifications'},
 {name:'v5-reference',suites:'v5-game-details reference-v5-fidelity powerplay-v5-browser product-rebuild-browser'},
];
// Only leaf-route/component changes are eligible for narrower testing.
// Shared CSS, contracts, configuration, tests, scripts and unknown paths
// deliberately retain the full suite, not a guessed subset.
const leaf=new Map([
 ['frontend/src/app/account/page.tsx',['access-and-layout','appearance-and-updates','design-secondary','all-viewports','v5-account']],
 ['frontend/src/app/results/page.tsx',['design-primary','all-viewports','design-secondary','v5-players','v5-reference']],
 ['frontend/src/app/results/player/[id]/page.tsx',['design-primary','all-viewports','access-and-layout','v5-players','v5-reference']],
 ['frontend/src/app/payments/page.tsx',['design-primary','design-secondary','access-and-layout','all-viewports','v5-reference']],
 ['frontend/src/app/schedule/page.tsx',['design-primary','design-secondary','appearance-and-updates','all-viewports','v5-reference']],
 ['frontend/src/components/PlayersWorkspace.module.css',['design-primary','appearance-and-updates','all-viewports','v5-players']],
 ['frontend/src/components/PrivateClubMembersHero.tsx',['design-primary','appearance-and-updates','all-viewports','v5-players']],
 ['frontend/src/app/games/[id]/play/page.tsx',['gameplay','access-and-layout','appearance-and-updates','all-viewports','v5-reference']],
 ['frontend/src/app/games/[id]/tv/page.tsx',['gameplay','access-and-layout','appearance-and-updates','all-viewports','v5-reference']],
 ['frontend/src/components/MemberLiveTable.tsx',['gameplay','access-and-layout','appearance-and-updates','all-viewports','v5-reference']],
]);
function webPlan(files,routine){
 const all=routine?[...shards,...v5]:shards;
 if(!routine||!Array.isArray(files)||!files.length||files.some(p=>!leaf.has(p)))return {mode:'full',include:all};
 const needed=new Set(files.flatMap(p=>leaf.get(p)));
 return {mode:'affected',include:all.filter(s=>needed.has(s.name))};
}
// Clean workspace consumes @domain from the legacy frontend and Worker
// contracts. Only proven unrelated native source/tests/assets can omit this
// additional web job; shared or unknown changes retain full coverage.
function cleanWorkspaceRequired(files,event){
 if(event!=='pull_request'&&event!=='push')return true;
 if(!Array.isArray(files)||!files.length)return true;
 return files.some(p=>typeof p!=='string'||/[\r\n\0]/.test(p)||!/^native\/(src\/|tests\/|assets\/|App\.tsx$)/.test(p));
}
function brandedOnly({event,ref,repository,protectedRef,head,parent,changed,request,apiChanged}){
 // Optimise only the already-authorised existing branded frontend update.
 // Manual, legacy, initial, production and ambiguous requests retain full checks.
 if(ref!==release||repository!=='jeemit1-art/pkr-reloaded'||protectedRef!=='true'||!SHA.test(head||'')||!SHA.test(parent||'')||event?.before!==parent||event?.after!==head||event?.ref!==ref||event?.forced!==false||event?.created!==false||event?.deleted!==false||!Array.isArray(changed)||changed.length!==1||changed[0]!==requestPath||apiChanged!==false)return false;
 const q=request;
 return !!q&&q.schema===1&&q.operation==='update_existing_branded_frontend_only'&&q.base_sha===parent&&q.branch===release.slice('refs/heads/'.length)&&q.target==='pkr-reloaded-frontend-branded-staging'&&q.requires_environment_review===true&&['allow_production','allow_api_publish','allow_billing','allow_domain_changes'].every(k=>q[k]===false)&&SHA.test(q.previous_api?.sha||'')&&SHA.test(q.previous_frontend?.sha||'');
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const diff=(a,b,...paths)=>git('diff','--no-renames','--name-only',a,b,'--',...paths).split('\n').filter(Boolean);
function eventData(){return JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));}
function main(){
 const kind=process.argv[2],env=process.env;let result;
 if(kind==='web'){
  const routine=env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF?.startsWith('refs/heads/development/pkr-dev-');
  let files=null;
  if(routine){
   try{
    const e=eventData(),head=git('rev-parse','HEAD');
    // A missing or force-pushed base is not an affected-only proof.
    if(e.forced!==false||e.created!==false||e.deleted!==false||e.after!==head||!SHA.test(e.before||'')||!SHA.test(head)||/^0+$/.test(e.before))throw Error('Unproven diff');
    git('merge-base','--is-ancestor',e.before,head);
    files=diff(e.before,head);
   }catch{files=null;}
  }
  // Batch 3 PRs also run the full V5-specific suites (no affected-only shortcut).
  const batch3=env.GITHUB_EVENT_NAME==='pull_request'&&env.GITHUB_HEAD_REF?.startsWith('development/pkr-batch3-');
  result=webPlan(files,routine||batch3);
  fs.appendFileSync(env.GITHUB_OUTPUT,'matrix='+JSON.stringify({include:result.include})+'\nmode='+result.mode+'\n');
  console.log('Browser plan: '+result.mode+' — '+result.include.map(x=>x.name).join(', '));
 }else if(kind==='stage'){
  let branded=false;
  if(env.GITHUB_EVENT_NAME==='push'){
   try{
    const event=eventData(),head=git('rev-parse','HEAD'),parent=git('rev-parse','HEAD^'),request=JSON.parse(fs.readFileSync(requestPath,'utf8'));
    const api=request.previous_api?.sha;
    const apiChanged=!SHA.test(api||'')||diff(api,head,'worker/src','worker/package.json','worker/package-lock.json','worker/wrangler.staging.toml','worker/migrations').length!==0;
    branded=brandedOnly({event,head,parent,request,apiChanged,changed:diff(parent,head),ref:env.GITHUB_REF,repository:env.GITHUB_REPOSITORY,protectedRef:env.GITHUB_REF_PROTECTED});
   }catch{branded=false;}
  }
  fs.appendFileSync(env.GITHUB_OUTPUT,'branded='+branded+'\n');
  console.log(branded?'Existing branded frontend update: one branded Cloudflare package, Next typecheck and full isolation; legacy build not needed.':'Full existing staging checks retained.');
 }else throw Error('Unknown CI plan');
}
if(require.main===module)main();
module.exports={webPlan,cleanWorkspaceRequired,brandedOnly,shards,v5};
