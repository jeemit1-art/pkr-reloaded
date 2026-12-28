// Runs only in the isolated candidate job. Does not commit or approve a lock.
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd(),candidate=resolve(root,'native-picker-candidate'),native=resolve(root,'native');
const originalFiles={"MemberCard.tsx":8702,"NativeHistoryDesk.tsx":21081};
for(const [name,length] of Object.entries(originalFiles))assert.equal(readFileSync(resolve(native,'src',name),'utf8').length,length,'Candidate overlay must be rebased on current '+name);
for(const name of ['MemberCard.tsx','NativeHistoryDesk.tsx','picker-records.ts','native-source-pickers.ts'])copyFileSync(resolve(candidate,name),resolve(native,'src',name));
copyFileSync(resolve(candidate,'picker-records.test.mjs'),resolve(native,'tests/picker-records.test.mjs'));
const path=resolve(native,'app.json'),app=JSON.parse(readFileSync(path,'utf8'));
assert(!app.expo.plugins.some(p=>(Array.isArray(p)?p[0]:p)==='expo-image-picker'));
app.expo.plugins.push(['expo-image-picker',{photosPermission:'Choose a photo for your PKR club profile.',cameraPermission:false,microphonePermission:false}]);
app.expo.android.blockedPermissions=[...new Set([...(app.expo.android.blockedPermissions||[]),'android.permission.CAMERA','android.permission.RECORD_AUDIO','android.permission.READ_MEDIA_IMAGES','android.permission.READ_MEDIA_VIDEO','android.permission.READ_EXTERNAL_STORAGE','android.permission.WRITE_EXTERNAL_STORAGE'])];
writeFileSync(path,JSON.stringify(app,null,2)+'\n');
console.log('Candidate source overlay applied locally; no production permissions or source files committed.');
