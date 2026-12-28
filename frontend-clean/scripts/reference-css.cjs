// The owner supplied HTML is the only canonical stylesheet. This decodes its
// original style element byte-for-byte; no legacy theme or CSS compiler.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const root=path.join(__dirname,'..');
const hash='0510af7374b176c003d8f5f0f68e88d321d05e63c4dbcfa9b82711660b4d7def';
const original=zlib.gunzipSync(Buffer.from(fs.readFileSync(path.join(root,'reference/approved-style.css.gz.b64'),'utf8').replace(/\s/g,''),'base64'));
if(crypto.createHash('sha256').update(original).digest('hex')!==hash)throw Error('Approved stylesheet fingerprint mismatch');
const adapters=fs.readFileSync(path.join(root,'reference/runtime-adaptations.css'),'utf8');
const output=Buffer.concat([original,Buffer.from('\n/* Runtime adaptations; see reference/README.md. */\n'+adapters)]);
const dest=path.join(root,'app/workspace.css');
if(process.argv.includes('--check')){if(!fs.existsSync(dest)||!fs.readFileSync(dest).equals(output))throw Error('Generated workspace CSS differs from the approved stylesheet and recorded adapters');}
else fs.writeFileSync(dest,output);
console.log('PASS original HTML stylesheet SHA-256 '+hash);

const table=fs.readFileSync(path.join(root,'public/reference-table.svg'),'utf8');
if(crypto.createHash('sha256').update(table).digest('hex')!=='5f2cfa1e33db27dd94fbbaffd7d17b6ed39d50a480456800e3c8fa2317e8f393')throw Error('Approved table artwork fingerprint mismatch');
const art='// Generated only from the SHA-256 verified approved artwork.\nexport const referenceTableSvg = '+JSON.stringify(table)+';\n';
const artDest=path.join(root,'app/reference-table-svg.ts');
if(process.argv.includes('--check')){if(!fs.existsSync(artDest)||fs.readFileSync(artDest,'utf8')!==art)throw Error('Generated reference table artwork differs');}
else fs.writeFileSync(artDest,art);
console.log('PASS exact embedded reference table SVG');
