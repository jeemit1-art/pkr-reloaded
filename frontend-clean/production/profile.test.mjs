import assert from 'node:assert/strict';
import {test} from 'node:test';
import {eligibleDashboard,verifiedDashboardTarget} from '../staging/dashboard-handoff.ts';
import {workspaceOrigin,reviewPath,referenceAsset,sameWorkspaceLink,productionWorkspace} from '../app/review-scope.ts';
test('production handoff and links are exact and fail closed',()=>{
 const e={origin:'https://mypkr.app',pathname:'/dashboard',search:'',hash:'',online:true,pendingPlan:false},me={id:'fixture'},room={id:'fixture-room',role:'host',status:'active'};
 assert(productionWorkspace);assert.equal(workspaceOrigin,e.origin);assert.equal(reviewPath,'/pkr-app/index.html');assert.equal(referenceAsset('icon.png'),'/pkr-app/icon.png');
 assert.equal(verifiedDashboardTarget(e,me,[room],e,'production'),reviewPath);assert.equal(verifiedDashboardTarget(e,me,[],e,'production'),reviewPath);
 for(const p of [{origin:'https://staging.mypkr.app'},{origin:'https://mypkr.app.invalid'},{search:'?workspace=legacy'},{search:'?plan=pro'},{search:'?invite=x'},{online:false},{pendingPlan:true}])assert(!eligibleDashboard({...e,...p},'production'));
 assert.equal(verifiedDashboardTarget(e,{},[room],e,'production'),null);assert.equal(verifiedDashboardTarget(e,me,[{...room,status:'archived'}],e,'production'),null);
 assert.equal(verifiedDashboardTarget(e,me,[room],{...e,search:'?code=x'},'production'),null);
 assert(sameWorkspaceLink('https://mypkr.app/invitations/accept/test'));assert.equal(sameWorkspaceLink('https://staging.mypkr.app/invitations/accept/test'),null);assert.equal(sameWorkspaceLink('https://x:m@mypkr.app/'),null);
});

test('handoff resolves before rendering legacy club widgets and preserves fallback authentication',async()=>{
 const {patchDashboard}=await import('../staging/install-dashboard-handoff.mjs');
 const {readFileSync}=await import('node:fs');
 const original=readFileSync(new URL('../../frontend/src/app/dashboard/page.tsx',import.meta.url),'utf8');
 const patched=patchDashboard(original);
 const authenticated=patched.indexOf('const [u,e] = await Promise.all([api.auth.me(), api.events.list()]);');
 const handoff=patched.indexOf('const handoff=verifiedDashboardTarget(initialWorkspaceEntry,u,e,captureDashboardEntry());');
 const navigate=patched.indexOf('window.location.replace(handoff);');
 const pending=patched.indexOf('workspaceNavigationPending=true;');
 const publish=patched.indexOf('setUser(u); setEvents(e.sort');
 assert(authenticated>=0&&authenticated<handoff&&handoff<navigate&&navigate<pending&&pending<publish);
 assert(patched.includes('finally { if(!workspaceNavigationPending)setLoading(false); }'));
 assert(patched.includes('void ensureApprovedDevice().catch(()=>{});'));
 assert(patched.includes('getToken()===accountToken&&verifiedDashboardTarget'));
 assert(patched.includes("router.replace('/mobile-login?help=recover')"));
});
