import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyAt} from '../scripts/verify-reviewed-lock.mjs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
test('active native build uses the exact successful picker dependency lock',()=>{
 const proof=verifyAt(root),review=JSON.parse(read('package-lock.review.json')),pkg=JSON.parse(read('package.json'));
 assert.equal(proof.lockSha256,'2922c7888ad5fc91726a6cfaf53ca6133d4e0140468f36f37ad110789be90fed');
 assert.equal(review.sourceSha,'8471db048e47080c6ebe43c390bedfe291902083');
 assert.equal(review.runId,52230168897);
 assert.equal(review.reviewStatus,'development-verified-release-review-pending');
 for(const [name,version] of Object.entries({"expo-document-picker":"58.0.5","expo-file-system":"58.0.18","expo-image-manipulator":"58.0.16","expo-image-picker":"58.0.10"}))assert.equal(pkg.dependencies[name],version);
 assert.equal(review.reviewEvidence.independentReleaseReview,false);
 assert.equal(review.reviewEvidence.physicalDeviceAcceptance,false);
 assert(read('scripts/check-release.mjs').includes("if(lockReview.reviewStatus==='development-verified-release-review-pending')fail("));
});
test('system pickers are wired into the normal native app without broad access or automatic saves',()=>{
 const config=JSON.parse(read('app.json')).expo,p=config.plugins.find(v=>Array.isArray(v)&&v[0]==='expo-image-picker');
 assert.equal(p[1].cameraPermission,false);assert.equal(p[1].microphonePermission,false);
 for(const perm of ['CAMERA','RECORD_AUDIO','READ_MEDIA_IMAGES','READ_MEDIA_VIDEO','READ_EXTERNAL_STORAGE','WRITE_EXTERNAL_STORAGE'])assert(config.android.blockedPermissions.includes('android.permission.'+perm));
 const profile=read('src/MemberCard.tsx'),history=read('src/NativeHistoryDesk.tsx'),picker=read('src/native-source-pickers.ts');
 assert(profile.includes('await pickProfileAvatar()')&&profile.includes('Photo prepared locally.'));
 assert(history.includes('await pickHistoricalCsv()')&&history.includes('No records have been uploaded or imported.'));
 assert(picker.includes('multiple:false')&&picker.includes('allowsMultipleSelection:false')&&picker.includes('exif:false')&&picker.includes('ownedCacheUri(uri,Paths.cache.uri)'));
 assert(!picker.includes('requestMediaLibraryPermissionsAsync')&&!picker.includes('launchCameraAsync'));
});
