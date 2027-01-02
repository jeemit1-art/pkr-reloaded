import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
 import {referencePalettes,presentationPalette,keepOriginalPresentation,referenceLayout,metricWidth} from '../src/reference-presentation.ts';
import {palettes} from '../src/theme-tokens.ts';
// The old immutable V5 stylesheet is retained, but V2 is the new visual contract.
const css=readFileSync(new URL('../../frontend-clean/reference/runtime-adaptations.css',import.meta.url),'utf8');
const tokens=s=>Object.fromEntries([...s.matchAll(/--v2-([a-z-]+):([^;}\s]+)/g)].map(m=>[m[1],m[2]]));
const dark=tokens(css.match(/\.frame\[data-design="production-v2"\]\{([^}]+)\}/)[1]),light=tokens(css.match(/html\[data-theme=light\] \.frame\[data-design="production-v2"\]\{([^}]+)\}/)[1]);
const pairs={bg:'bg',chrome:'surface',paper:'surface',raised:'raised',ink:'text',muted:'muted',line:'line',accent:'lime',accentText:'accent-text',positive:'good',negative:'bad',link:'link'};
const normal=s=>/^#[a-f0-9]{3}$/i.test(s)?'#'+s.slice(1).split('').map(c=>c+c).join(''):s;
test('exact approved colour tokens are scoped to non-game presentation',()=>{
 for(const [mode,vars] of [['dark',dark],['light',light]]){for(const [native,web] of Object.entries(pairs))assert.equal(referencePalettes[mode][native],normal(vars[web]),native);assert.equal(presentationPalette(mode,false),palettes[mode]);assert.equal(presentationPalette(mode,true),referencePalettes[mode])}
});
test('all visible game-session and offline recovery presentations keep the original theme',()=>{
 for(const manager of [false,true]){assert(keepOriginalPresentation(false,'games','sessions',manager));for(const screen of ['home','players','results','payments','account']){assert(!keepOriginalPresentation(false,screen,'sessions',manager));assert(keepOriginalPresentation(true,screen,'sessions',manager))}for(const tab of ['rsvps','calendar','history'])assert(!keepOriginalPresentation(false,'games',tab,manager))}
 assert(keepOriginalPresentation(false,'games','tools',false));assert(!keepOriginalPresentation(false,'games','tools',true));
});
test('responsive reference dimensions and measured metric cards fit phones and tablets',()=>{
 for(const width of [320,360,390,430,768,820,821,1024,1120,1121,1440,1600,2048]){const l=referenceLayout(width);assert.equal(l.sidebar,width<=680?0:width<=1000?172:208);assert.equal(l.headerHeight,width<=680?62:72);assert(l.contentWidth<=1220);assert(l.contentWidth+l.sidebar+2*l.contentPadding<=width);const card=metricWidth(l.contentWidth,l.columns);assert(card*l.columns+10*(l.columns-1)<=l.contentWidth);assert(card>=100);assert.equal(l.heroHeight,184);assert.equal(l.columns,width<=680?2:4)}
});
test('shared game controls are protected by an explicit nested provider',()=>{
 const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),work=readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
 const start=app.indexOf('<ReferencePresentation enabled={false}>'),end=app.indexOf('</ReferencePresentation>',start);
 assert(start>=0&&end>start);assert(app.slice(start,end).includes('<HostWorkspace'));assert(app.slice(start,end).includes('<LiveWorkspace'));assert(app.includes('enabled={!originalPresentation}'));assert(work.includes('if(!isReferencePalette(p))return base'));assert(!app.includes('<WebView'));
});

test('club cards and shared native controls implement the approved invitation-led visual system',()=>{
 const card=readFileSync(new URL('../src/NativeClubOverviewCard.tsx',import.meta.url),'utf8'),dashboard=readFileSync(new URL('../src/NativeDashboardInsights.tsx',import.meta.url),'utf8'),tools=readFileSync(new URL('../src/NativeClubExperience.tsx',import.meta.url),'utf8'),clean=readFileSync(new URL('../../frontend-clean/app/club-overview-card.tsx',import.meta.url),'utf8'),legacy=readFileSync(new URL('../../frontend/src/components/ClubOverviewCard.tsx',import.meta.url),'utf8'),controls=readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');
 assert.equal(clean,legacy,'Shared web card markup must not diverge');
 for(const v of ['To pay','To receive','Awaiting confirmation','Next session','Pending tasks','Current club'])assert(card.includes(v)&&clean.includes(v),v);
 assert(dashboard.includes('<NativeClubOverviewCard')&&tools.includes('<NativeClubOverviewCard'));
 assert(card.includes('backgroundColor:p.paper')&&card.includes('color:p.accentOnSurface')&&card.includes('color:p.positive')&&card.includes('color:p.negative'));
 assert(controls.includes('if(!isReferencePalette(p))return base'));assert(controls.includes('minHeight:44,borderWidth:1,borderColor:p.accent'));
});
