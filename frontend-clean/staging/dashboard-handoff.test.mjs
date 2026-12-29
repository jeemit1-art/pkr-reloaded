import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eligibleDashboard,verifiedDashboardTarget} from './dashboard-handoff.ts';
const entry={origin:'https://staging.mypkr.app',pathname:'/dashboard',search:'',hash:'',online:true,pendingPlan:false};
const member={id:'fictional-account'},rooms=[{id:'fictional-club',role:'member',status:'active'}];
test('only an ordinary online staging dashboard with a verified account and active club or empty club list adopts the redesign',()=>{
 assert.equal(verifiedDashboardTarget(entry,member,rooms,entry),'/pkr-review/index.html');
 assert.equal(verifiedDashboardTarget({...entry,search:'?code=synthetic'},member,rooms,entry),'/pkr-review/index.html');
 assert.equal(verifiedDashboardTarget({...entry,search:'?code=synthetic'},member,rooms,{...entry,search:'?code=synthetic'}),null);
 for(const patch of [{origin:'https://mypkr.app'},{origin:'http://127.0.0.1:3000'},{origin:'https://staging.mypkr.app.example.invalid'},{pathname:'/games/fixture/play'},{pathname:'/account'},{search:'?workspace=legacy'},{search:'?subscribe=pro'},{search:'?code=synthetic&room=fixture'},{search:'?code=x&code=y'},{search:'?upgraded=1'},{search:'?scanInvite=1'},{hash:'#pkr-rooms'},{hash:'#my-invitations'},{online:false},{pendingPlan:true}])assert.equal(eligibleDashboard({...entry,...patch}),false,JSON.stringify(patch));
 assert.equal(verifiedDashboardTarget(entry,member,[],entry),'/pkr-review/index.html');
 assert.equal(verifiedDashboardTarget({...entry,search:'?code=synthetic'},member,[],entry),'/pkr-review/index.html');
 assert.equal(verifiedDashboardTarget(entry,member,[],{...entry,pendingPlan:true}),null);
 for(const [person,clubs] of [[{},rooms],[{},[]],[member,null],[member,[null]],[member,[{id:'x',role:'member',status:'ended'}]],[member,[{id:'x',role:'unknown',status:'active'}]]])assert.equal(verifiedDashboardTarget(entry,person,clubs,entry),null);
});
