// Test-only resolver for the native app's extensionless local TS imports.
import {registerHooks} from 'node:module';
import {extname} from 'node:path';
const root=new URL('../src/',import.meta.url).href;
export async function importNative(relative){
 if(!relative.startsWith('../src/')||!relative.endsWith('.ts'))throw Error('Only native source modules may be tested');
 const url=new URL(relative,import.meta.url);
 if(!url.href.startsWith(root))throw Error('Outside native source');
 const hook=registerHooks({resolve(specifier,context,nextResolve){
  if(context.parentURL?.startsWith(root)&&specifier.startsWith('.')&&!extname(specifier)){
   const target=new URL(specifier+'.ts',context.parentURL);
   if(!target.href.startsWith(root))throw Error('Outside native source');
   return nextResolve(target.href,context);
  }
  return nextResolve(specifier,context);
 }});
 try{return await import(url.href)}finally{hook.deregister()}
}
