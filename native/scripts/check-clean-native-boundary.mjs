// Scope proof for this clean-room branch only. Never relax original gameplay checks.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base='4111aaca7962f6343fd4425c047fd60127b1ad53';
const git=(args)=>execFileSync('git',args,{encoding:'utf8'});
const changed=git(['diff','--name-only',base,'HEAD','--','native']).trim().split('\n').filter(Boolean);
const allowed=new Set(['native/App.tsx','native/src/theme.tsx','native/src/theme-tokens.ts','native/src/reference-presentation.ts','native/src/V5Home.tsx','native/src/NativeWorkspace.tsx','native/src/NativeAccount.tsx','native/README.md','native/scripts/check-clean-native-boundary.mjs','native/tests/reference-presentation.test.mjs','native/src/native-pregame-records.ts','native/src/NativePreGameDesk.tsx','native/src/api.ts','native/tests/native-pregame.test.mjs','native/src/native-history.ts','native/src/NativeHistoryDesk.tsx','native/tests/native-history.test.mjs','native/src/native-player-admin.ts','native/src/NativePlayerAdmin.tsx','native/src/MemberCard.tsx','native/tests/native-player-admin.test.mjs','native/tests/v5-home.test.mjs','native/src/reference-archive.ts','native/src/reference-archive-device.ts','native/tests/reference-archive.test.mjs','native/package.json','native/package-lock.json','native/package-lock.review.json','native/app.json','native/scripts/check-release.mjs','native/scripts/restore-reviewed-lock.py','native/src/native-source-pickers.ts','native/src/picker-records.ts','native/tests/picker-records.test.mjs','native/tests/picker-promotion.test.mjs','native/scripts/prepare-brand-assets.mjs','native/tests/reference-artwork.test.mjs','native/scripts/check-reference-artwork.mjs','native/src/reference-font-policy.ts','native/src/reference-fonts.ts','native/scripts/prepare-reference-fonts.py','native/scripts/prepare-reference-fonts.mjs','native/scripts/check-reference-fonts.mjs','native/reference-fonts.review.json','native/tests/reference-font.test.mjs','native/tests/reference-acceptance.test.mjs','native/src/NativeClubExperience.tsx','native/src/native-club-experience-records.ts','native/tests/native-club-experience.test.mjs','native/src/HostWorkspace.tsx','native/src/host-records.ts','native/src/tournament-create.ts','native/src/NativeTournamentCreate.tsx','native/tests/tournament-create.test.mjs','native/src/NativeSavedTournamentSetup.tsx','native/src/NativeAdvancedTournamentTools.tsx','native/src/tournament-advanced.ts','native/tests/tournament-advanced.test.mjs']);
assert(changed.every(p=>allowed.has(p)),'Unexpected native runtime change: '+changed.filter(p=>!allowed.has(p)).join(', '));
const before=git(['show',base+':native/App.tsx']),after=readFileSync('native/App.tsx','utf8');
const begin="<View style={gameView==='sessions'||(gameView==='tools'&&!canManage)?s.sectionBody:s.hiddenSection}>";
const end="{gameView==='tools'&&canManage&&<>";
function session(source){const i=source.indexOf(begin),j=source.indexOf(end,i);assert(i>=0&&j>i);return source.slice(i,j).replace('</ReferencePresentation>','').trim()}
assert.equal(session(after),session(before),'Original mounted game/session contents changed');
const originalStyle=before.slice(before.indexOf('const styles=(palette:Palette)=>StyleSheet.create({'));
assert(after.includes(originalStyle.trim()),'Original shell style definition changed');
const oldPalette=git(['show',base+':native/src/theme-tokens.ts']);
const newPalette=readFileSync('native/src/theme-tokens.ts','utf8');
assert.equal(newPalette.replace('// Structural type for the separate non-game reference palette; values above are unchanged.\nexport type Palette=Record<keyof typeof palettes[Mode],string>;','export type Palette=typeof palettes[Mode];'),oldPalette,'Original gameplay palette values changed');
const original=git(['show',base+':native/src/NativeWorkspace.tsx']);
const current=readFileSync('native/src/NativeWorkspace.tsx','utf8');
const oldStyles=original.slice(original.indexOf('const styles=(palette:Palette)=>StyleSheet.create({')).trim();
assert(current.includes(oldStyles.replace('const styles=','const originalStyles=')),'Original shared control styles changed');
console.log('PASS protected native source allowlist, original session JSX, original palette and original shared styles');

const oldApi=git(['show',base+':native/src/api.ts']),newApi=readFileSync('native/src/api.ts','utf8');
assert(newApi.startsWith(oldApi),'Existing native API/gameplay transport changed');
assert(!readFileSync('native/src/NativePreGameDesk.tsx','utf8').includes('<HostWorkspace'),'Pre-game desk must not recreate active gameplay');

// Confirm the active picker modules are exactly the successful candidate overlay.
const pickerCandidate='8471db048e47080c6ebe43c390bedfe291902083';
for(const name of ['MemberCard.tsx','NativeHistoryDesk.tsx','native-source-pickers.ts','picker-records.ts'])assert.equal(readFileSync('native/src/'+name,'utf8'),git(['show',pickerCandidate+':native-picker-candidate/'+name]),'Picker source differs from verified candidate: '+name);
assert.equal(readFileSync('native/tests/picker-records.test.mjs','utf8'),git(['show',pickerCandidate+':native-picker-candidate/picker-records.test.mjs']),'Picker tests differ from verified candidate');

const originalAssets=git(['show',base+':native/scripts/prepare-brand-assets.mjs']);
assert(readFileSync('native/scripts/prepare-brand-assets.mjs','utf8').startsWith(originalAssets),'Original native brand/game art generation changed');

const fontCandidate='8f848ff2869a5f93a8d42e180d87cdd96ae19b8c';
for(const name of ['reference-font-policy.ts','reference-fonts.ts'])assert.equal(readFileSync('native/src/'+name,'utf8'),git(['show',fontCandidate+':native-font-candidate/'+name]),'Reference font runtime differs from successful candidate');
const baseFontLock=JSON.parse(git(['show',fontCandidate+':native/package-lock.json'])),newFontLock=JSON.parse(readFileSync('native/package-lock.json','utf8'));
assert.deepEqual(newFontLock.packages['node_modules/expo-font'],baseFontLock.packages['node_modules/expo/node_modules/expo-font']);
const expectedFontLock=structuredClone(baseFontLock);expectedFontLock.packages[''].dependencies['expo-font']='58.0.12';expectedFontLock.packages['node_modules/expo-font']=expectedFontLock.packages['node_modules/expo/node_modules/expo-font'];delete expectedFontLock.packages['node_modules/expo/node_modules/expo-font'];
assert.equal(expectedFontLock.packages['node_modules/node-forge'].version,'1.4.5');
const patchedForge={"version":"1.5.0","resolved":"https://registry.npmjs.org/node-forge/-/node-forge-1.5.0.tgz","integrity":"sha512-tgu4P1sZf7VLoFb6MYApMTG1R2wEItBN7GFtY180fgwO7ePGH7yIzRK97YsRiRJJZZTwEFOHnz+naCvz8DJgMQ==","license":"(BSD-3-Clause OR GPL-2.0)","engines":{"node":">= 6.13.0"}};
assert.deepEqual(newFontLock.packages['node_modules/node-forge'],patchedForge,'Exact verified node-forge security patch differs');
expectedFontLock.packages['node_modules/node-forge']=patchedForge;
assert.deepEqual(newFontLock,expectedFontLock,'Native dependency graph changed beyond verified SDK font relocation and one-package security patch');

// The shared host screen includes live gameplay, so enforce exact boundaries
// around the previously reviewed pre-game scheduler; no live action or style edit.
const tournamentBase='09baf4352aa76ddb6bd0ab388ac7ab5e5026d5b8';
const originalHost=git(['show',tournamentBase+':native/src/HostWorkspace.tsx']),updatedHost=readFileSync('native/src/HostWorkspace.tsx','utf8');
const oldStart=originalHost.indexOf(' function start(){'),newStart=updatedHost.indexOf(' function start(){');
const oldForm=originalHost.indexOf('   {schedule&&<>'),newForm=updatedHost.indexOf('   {schedule&&<>');
const oldEnd=originalHost.indexOf('   <Action label="Refresh saved games"',oldForm),newEnd=updatedHost.indexOf('   <Action label="Refresh saved games"',newForm);
assert(oldStart>=0&&newStart>=0&&oldForm>oldStart&&newForm>newStart&&oldEnd>oldForm&&newEnd>newForm);
assert.equal(updatedHost.slice(newStart,newForm),originalHost.slice(oldStart,oldForm),'Original start/live actions changed');
assert.equal(updatedHost.slice(newEnd),originalHost.slice(oldEnd),'Original saved/active game UI or styles changed');
assert.equal(updatedHost.slice(0,updatedHost.indexOf("import {NativeTemplates}")),originalHost.slice(0,originalHost.indexOf("import {NativeTemplates}")),'Original live imports changed');
assert.equal(readFileSync('native/src/tournament-create.ts','utf8'),readFileSync('frontend-clean/app/tournament-create.ts','utf8'),'Web/native tournament model mismatch');
