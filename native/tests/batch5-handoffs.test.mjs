import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';
const root=new URL('../',import.meta.url);const read=p=>readFileSync(new URL(p,root),'utf8');
function files(folder){return readdirSync(new URL(folder,root),{withFileTypes:true}).flatMap(x=>x.isDirectory()?files(folder+x.name+'/'):/\.tsx?$/.test(x.name)?[folder+x.name]:[])}
test('M04 source inventory: explicitly identify external handoff sites for subsequent device review',()=>{
 const sites=['App.tsx',...files('src/')].flatMap(p=>read(p).split('\n').flatMap((line,i)=>/Linking\.(?:openURL|openSettings|canOpenURL)|WebBrowser\.|openWebWorkspace\(|openGamePlanning\(|openAuthSession|openBrowserAsync/.test(line)?[{file:p,line:i+1,kind:line.includes('mailto:')?'email':/whatsapp|directedDraftLink/i.test(line)?'share':/openWebWorkspace|openGamePlanning/.test(line)?'workspace':'external or permission settings'}]:[]));
 console.log('BATCH5_NATIVE_HANDOFFS '+JSON.stringify(sites));assert(sites.some(x=>x.file==='App.tsx'));assert(sites.some(x=>x.file==='src/NativeWorkspace.tsx'));assert(sites.some(x=>x.file==='src/PrivacyWorkspace.tsx'));
});
test('M05 native payment export replaces browser-only ledger shortcut and retains explicit exception path',()=>{
 const workspace=read('src/NativeWorkspace.tsx'),app=read('App.tsx'),exporter=read('src/NativePaymentExport.tsx');
 assert(!workspace.includes('All club records & export (web)'));assert.equal(workspace.split('<NativePaymentExport key=').length-1,2);
 assert(app.includes('Open native hosting tools'));assert(app.includes('Review club payments and export'));assert(app.includes('Open exception host console (web)'));
 assert(exporter.includes('await getMe()'));assert(exporter.includes('await getRooms()'));assert(exporter.includes('fresh.signature!==review.signature'));assert(!exporter.includes('Linking.openURL'));
});
