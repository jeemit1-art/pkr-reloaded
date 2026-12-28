// Build-time-only deterministic generation. The app never downloads fonts.
// Reuse checked assets when present; otherwise use an isolated Python environment.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {checkReferenceFonts} from './check-reference-fonts.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
function run(command,args){const r=spawnSync(command,args,{cwd:root,stdio:'inherit',windowsHide:true});if(r.error||r.status!==0)throw Error('Reference font preparation failed: '+command+' '+args.slice(0,2).join(' '))}
let current=false;
try{console.log('PASS '+checkReferenceFonts()+' existing reviewed font faces');current=true}catch{}
if(!current){
 const tools=join(root,'node_modules','.cache','pkr-font-tools-v1');
 const py=join(tools,process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python');
 const probe=command=>spawnSync(command,['-c','import sys; assert sys.version_info >= (3,10)'],{stdio:'ignore',windowsHide:true}).status===0;
 const versionCheck=()=>spawnSync(py,['-c','import importlib.metadata as m; assert m.version("fonttools")=="4.63.0" and m.version("brotli")=="1.2.0"'],{stdio:'ignore',windowsHide:true}).status===0;
 if(!existsSync(py)){
  const python=[process.env.PKR_REFERENCE_PYTHON,'python3','python'].filter(Boolean).find(probe);
  if(!python)throw Error('Python 3.10+ with venv is required to generate the reviewed PKR native fonts. Install Python or supply PKR_REFERENCE_PYTHON.');
  mkdirSync(resolve(tools,'..'),{recursive:true});run(python,['-m','venv',tools]);
 }
 if(!versionCheck())run(py,['-m','pip','--isolated','install','--disable-pip-version-check','--only-binary=:all:','--no-deps','--index-url','https://pypi.org/simple','fonttools==4.63.0','brotli==1.2.0']);
 if(!versionCheck())throw Error('Unexpected font conversion tool versions');
 run(py,[join(root,'scripts','prepare-reference-fonts.py')]);
 console.log('PASS '+checkReferenceFonts()+' exact reviewed generated native font faces');
}
