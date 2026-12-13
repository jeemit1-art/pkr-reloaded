
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withoutDownloadResolver,verifyLocalJdk} from '../scripts/local-android-toolchain.mjs';
test('local JDK fallback changes only the exact optional pinned resolver',()=>{
 for(const declaration of [
  '  id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0")',
  '  id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"'
 ]){
  const input='pluginManagement { repositories { gradlePluginPortal(); google(); mavenCentral() } }\nplugins {\n'+declaration+'\n  id("other.plugin") version "2.0"\n}\nrootProject.name = "native"\n';
  const out=withoutDownloadResolver(input);
  assert.ok(out.includes('gradlePluginPortal(); google(); mavenCentral()'));
  assert.ok(out.includes('id("other.plugin") version "2.0"'));
  assert.ok(out.includes('rootProject.name = "native"'));
  assert.ok(!out.includes('foojay-resolver-convention'));
 }
});
test('unknown declarations, multiple references and missing JDK fail closed',()=>{
 assert.throws(()=>withoutDownloadResolver('plugins {}'));
 assert.throws(()=>withoutDownloadResolver('id("org.gradle.toolchains.foojay-resolver-convention") version "2.0"'));
 assert.throws(()=>withoutDownloadResolver('id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"\n// org.gradle.toolchains.foojay-resolver-convention'));
 assert.throws(()=>verifyLocalJdk(''));
});

test('single-line upstream Kotlin plugins block supports the same pinned resolver only',()=>{
 const prefix='pluginManagement { repositories { gradlePluginPortal(); google(); mavenCentral() } }\n',suffix='\ninclude(":react-native-gradle-plugin", ":settings-plugin", ":shared")\nrootProject.name = "gradle-plugin-root"\n';
 const declaration='plugins { id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }';
 const out=withoutDownloadResolver(prefix+declaration+suffix);
 assert.ok(out.startsWith(prefix));assert.ok(out.endsWith(suffix));assert.ok(!out.includes('foojay-resolver-convention'));
 assert.throws(()=>withoutDownloadResolver(prefix+declaration.replace('1.0.0','2.0.0')+suffix));
 assert.throws(()=>withoutDownloadResolver(prefix+declaration+'\n'+declaration+suffix));
 assert.throws(()=>withoutDownloadResolver(prefix+declaration.replace(' }','; id("other.plugin") }')+suffix));
});
