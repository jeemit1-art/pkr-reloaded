import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {referencePalettes,presentationPalette,keepOriginalPresentation,referenceLayout,metricWidth} from '../src/reference-presentation.ts';
import {palettes} from '../src/theme-tokens.ts';
const css=gunzipSync(Buffer.from(readFileSync(new URL('../../frontend-clean/reference/approved-style.css.gz.b64',import.meta.url),'utf8').trim(),'base64')).toString('utf8');
const tokens=(s)=>Object.fromEntries([...s.matchAll(/--([a-z]+):([^;}]*)/g)].map(m=>[m[1],m[2]]));
const dark=tokens(css.match(/:root\{([^}]+)\}/)[1]),light=tokens(css.match(/html\[data-theme=light\]\{([^}]+)\}/)[1]);
const pairs={bg:'bg',chrome:'shell',paper:'panel',raised:'raised',ink:'ink',muted:'muted',line:'line',accent:'accent',accentText:'onaccent',positive:'green',negative:'red'};
const normal=s=>/^#[a-f0-9]{3}$/i.test(s)?'#'+s.slice(1).split('').map(c=>c+c).join(''):s;
test('exact approved colour tokens are scoped to non-game presentation',()=>{
 for(const [mode,vars] of [['dark',dark],['light',light]]){for(const [native,web] of Object.entries(pairs))assert.equal(referencePalettes[mode][native],normal(vars[web]),native);assert.equal(presentationPalette(mode,false),palettes[mode]);assert.equal(presentationPalette(mode,true),referencePalettes[mode])}
});
test('all visible game-session and offline recovery presentations keep the original theme',()=>{
 for(const manager of [false,true]){assert(keepOriginalPresentation(false,'games','sessions',manager));for(const screen of ['home','players','results','payments','account']){assert(!keepOriginalPresentation(false,screen,'sessions',manager));assert(keepOriginalPresentation(true,screen,'sessions',manager))}for(const tab of ['rsvps','calendar','history'])assert(!keepOriginalPresentation(false,'games',tab,manager))}
 assert(keepOriginalPresentation(false,'games','tools',false));assert(!keepOriginalPresentation(false,'games','tools',true));
});
test('responsive reference dimensions and measured metric cards fit phones and tablets',()=>{
 for(const width of [320,360,390,430,768,820,821,1024,1120,1121,1440,1600,2048]){const l=referenceLayout(width);assert.equal(l.sidebar,width<=820?0:222);assert.equal(l.headerHeight,width<=820?62:64);assert(l.contentWidth<=1240);assert(l.contentWidth+l.sidebar+2*l.contentPadding<=width);const card=metricWidth(l.contentWidth,l.columns);assert(card*l.columns+10*(l.columns-1)<=l.contentWidth);assert(card>=100);assert.equal(l.heroHeight,width<=820?236:width<=1120?255:266);assert.equal(l.columns,width<=820?2:4)}
});
test('shared game controls are protected by an explicit nested provider',()=>{
 const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),work=readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
 const start=app.indexOf('<ReferencePresentation enabled={false}>'),end=app.indexOf('</ReferencePresentation>',start);
 assert(start>=0&&end>start);assert(app.slice(start,end).includes('<HostWorkspace'));assert(app.slice(start,end).includes('<LiveWorkspace'));assert(app.includes('enabled={!originalPresentation}'));assert(work.includes('if(!isReferencePalette(p))return base'));assert(!app.includes('<WebView'));
});
