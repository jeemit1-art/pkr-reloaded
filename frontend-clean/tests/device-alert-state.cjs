'use strict';
const ts=require('typescript'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../app/device-alert-state.ts'),'utf8');
const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const compiled={};vm.runInNewContext(code,{exports:compiled});
const {classifyDevice,showDeviceAlert,alertCopy}=compiled;
const ready={permission:'granted',installed:true,ios:false,secure:true,worker:true,subscription:true,registered:true};
assert.equal(classifyDevice(ready),'enabled');
for(const [facts,want] of [
 [{registered:false},'off'],[{registered:null},'unknown'],[{permission:'denied'},'blocked'],
 [{permission:'default'},'off'],[{worker:false},'install'],[{subscription:false},'off'],
 [{permission:'unsupported'},'unsupported'],[{secure:false},'unsupported'],
 [{ios:true,installed:false,permission:'unsupported'},'install'],
 [{ios:true,installed:true},'enabled'],
])assert.equal(classifyDevice({...ready,...facts}),want);
assert(alertCopy.enabled.detail.includes('Test delivery separately'));
for(const status of ['checking','enabled','off','blocked','install','unsupported','unavailable','unknown']){
 assert.equal(showDeviceAlert(status,true,false),true,'Account always includes device controls');
 assert.equal(showDeviceAlert(status,false,true),false,'Dismissed reminder stays hidden until next entry');
 assert.equal(showDeviceAlert(status,false,false),!['checking','enabled'].includes(status),'No permanent banner on a registered Home');
}
const ui=fs.readFileSync(path.join(__dirname,'../app/device-alerts.tsx'),'utf8');
assert(ui.includes('visibilitychange')&&ui.includes('pageshow')&&ui.includes('useNotificationVisit(memberId,roomId,status===\'enabled\')'));
const visitHook=fs.readFileSync(path.join(__dirname,'../app/use-notification-visit.ts'),'utf8');assert(visitHook.includes('visit.subscribe(read)')&&visitHook.includes('browserNotificationVisit()?.registered(scope)'));
assert(ui.includes("if(kind==='enable'&&currentPermission()==='default')"));
assert(ui.includes("if(lock.current||!productionWorkspace)return"));
assert(ui.includes('await verifyAccess(roomId,memberId)')&&ui.includes('await recordedWebTest(roomId,memberId)'));
const delivery=fs.readFileSync(path.join(__dirname,'../app/use-web-delivery.ts'),'utf8');
const recordedTest=delivery.slice(delivery.indexOf('export async function recordedWebTest'),delivery.indexOf('export async function confirmWebTest'));
assert(recordedTest.includes('const c=await context(roomId,memberId)'));
assert(recordedTest.includes('getToken()!==c.token')&&recordedTest.includes("c.facts.permission!=='granted'")&&recordedTest.includes('c.facts.registered!==true')&&recordedTest.includes('!c.endpoint'));
assert(recordedTest.includes('await api.events.testPush(roomId,c.endpoint)'));
assert(recordedTest.includes('save(c.key,deliveryEvidence(ack))'));
assert(!ui.includes('serviceWorker.register('));
assert(ui.includes('if(!showDeviceAlert(status,account,dismissed))return null'));
assert(ui.includes('account&&testResult')&&ui.includes("if(kind==='test')setTestResult"));
console.log('PASS permission, installation, server-registration, opt-in, read-only entry reminder and delivery-status boundaries');
