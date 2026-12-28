const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const layout=fs.readFileSync(path.join(root,'app/layout.tsx'),'utf8'),css=fs.readFileSync(path.join(root,'app/workspace.css'),'utf8'),workspace=fs.readFileSync(path.join(root,'app/workspace.tsx'),'utf8');
assert.deepEqual([...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map(m=>m[1]),['./workspace.css']);
assert(!css.includes('!important'));assert(!/@import\b/.test(css));
for(const value of ['--bg:#0b0f17','--panel:#141d2a','--bg:#f4f6f8','grid-template-columns:222px minmax(0,1fr)','grid-template-rows:64px minmax(0,1fr)','max-width:1240px','min-height:266px','min-height:236px','@container pkr (max-width:820px)'])assert(css.includes(value),value);
for(const importPath of [...workspace.matchAll(/from ['"](@domain\/[^'"]+)['"]/g)].map(m=>m[1]))assert(['@domain/api','@domain/game-status'].includes(importPath));
assert(!/from ['"].*(components\/|pkr-v5|legacy)/.test(workspace));
console.log('PASS clean design boundary, exact reference dimensions and shared domain allowlist');
