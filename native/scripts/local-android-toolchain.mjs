
/** Staging CI only: use an already installed, verified JDK when the optional
 * Foojay toolchain download resolver cannot be retrieved. Do not change the
 * npm lock, Gradle wrapper, application dependencies, repositories or
 * signature checks. The subsequent real Gradle build still has to pass. */
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function withoutDownloadResolver(text){
 const standalone=/^[ \t]*id\(["']org\.gradle\.toolchains\.foojay-resolver-convention["']\)(?:[ \t]*\.version\(["']1\.0\.0["']\)|[ \t]+version[ \t]+["']1\.0\.0["'])[ \t]*(?:\/\/[^\r\n]*)?\r?$/gm;
 const inline=/^[ \t]*plugins[ \t]*\{[ \t]*id\(["']org\.gradle\.toolchains\.foojay-resolver-convention["']\)(?:[ \t]*\.version\(["']1\.0\.0["']\)|[ \t]+version[ \t]+["']1\.0\.0["'])[ \t]*\}[ \t]*(?:\/\/[^\r\n]*)?\r?$/gm;
 const matches=[...text.matchAll(standalone),...text.matchAll(inline)];
 if(matches.length!==1)throw Error('Unexpected React Native settings; review the exact toolchain declaration instead of patching an unknown build.');
 const updated=text.replace(standalone,'  // PKR staging: use the locally installed JDK; auto-provisioning is disabled.').replace(inline,'// PKR staging: use the locally installed JDK; auto-provisioning is disabled.');
 if(updated.includes('org.gradle.toolchains.foojay-resolver-convention'))throw Error('Additional resolver references require manual review.');
 return updated;
}

export function verifyLocalJdk(home){
 if(!home||!existsSync(resolve(home,'bin','java'))||!existsSync(resolve(home,'bin','javac')))throw Error('A complete installed JDK 17 is required.');
 const java=execFileSync(resolve(home,'bin','javac'),['-version'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 if(!/^javac 17(?:\.|\s|$)/.test(java.trim()))throw Error('The installed compiler is not JDK 17.');
 return java.trim();
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.env.CI!=='true'||process.env.EXPO_PUBLIC_API_URL!=='https://pkr-reloaded-worker-staging.jeemit1.workers.dev')
  throw Error('Local toolchain fallback is only authorised for the isolated staging CI build.');
 const version=verifyLocalJdk(process.env.JAVA_HOME);
 const settings=fileURLToPath(new URL('../node_modules/@react-native/gradle-plugin/settings.gradle.kts',import.meta.url));
 const original=readFileSync(settings,'utf8'),updated=withoutDownloadResolver(original);
 writeFileSync(settings,updated,'utf8');
 console.log('Using '+version+' from the existing runner; optional JDK provisioning resolver removed from the temporary included build only.');
}
