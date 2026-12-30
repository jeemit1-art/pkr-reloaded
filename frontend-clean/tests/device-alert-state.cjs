'use strict';
const ts=require('typescript'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../app/device-alert-state.ts'),'utf8');
const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const compiled={};vm.runInNewContext(code,{exports:compiled});
const {classifyDevice,alertCopy}=compiled;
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
const ui=fs.readFileSync(path.join(__dirname,'../app/device-alerts.tsx'),'utf8');
assert(ui.includes('visibilitychange')&&ui.includes('pageshow')&&ui.includes('setDismissed(false)'));
assert(ui.includes("if(kind==='enable'&&currentPermission()==='default')"));
assert(ui.includes("if(lock.current||!productionWorkspace)return"));
assert(ui.includes('await verifyAccess(roomId,memberId)')&&ui.includes('await api.events.testPush(roomId,sub.endpoint)'));
assert(!ui.includes('serviceWorker.register('));
console.log('PASS permission, installation, server-registration, opt-in, read-only entry reminder and delivery-status boundaries');
