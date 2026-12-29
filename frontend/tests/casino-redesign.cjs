'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

const games=read('src/components/PrivateClubGamesLobby.tsx');
const room=read('src/app/events/[id]/page.tsx');
const css=read('src/app/pkr-night-is-on.css');
assert.doesNotThrow(()=>postcss.parse(css));
assert(room.includes('<PrivateClubGamesLobby'),'Main Games tab must render redesigned lobby');
for(const name of ['data-pkr-workspace-heading','p.navigation','data-pkr-session','StartGameButton','data-pkr-manage-game',"p.view==='current'"]){
 assert(games.includes(name),'Missing interactive game-night component '+name);
}
assert(room.includes("useState<'current'|'history'|'tools'>('current')")&&room.includes("url.searchParams.set('gamesView','history')"),'Current, history and hosting views must be stateful');
assert(!games.includes('pkr-cf-hero-metrics')&&!games.includes('pkr-cf-explore'),'Duplicate game filters and footer navigation must not return');
assert(games.includes('StartGameButton'),'Host start remains a primary action');
for(const action of ['onQuickSeat','onRsvpSettings','onCancel','onDelete','onWatch','onRsvp','onShare','onOpenTable']){
 assert(games.includes(action),'Game-night callbacks unavailable: '+action);
}
const archive=read('src/components/GamesArchive.tsx');
assert(games.includes('p.settled.slice()')&&games.includes('unfinished={p.unfinished}')&&archive.includes('[...completed,...unfinished]')&&archive.includes('gameIds:games.map(g=>g.id)'),'Game archive must use actual records');
assert(games.includes("(['yes','maybe','no'] as const)")&&games.includes('p.onRsvp(g.id,choice)'),'RSVP must use the existing authorisation path');
assert(!games.includes('/images/casino/'),'No casino stock art in the official Games composition');
assert(!games.includes('pkr-cf-hero-photo'),'No scenic hero image in active Games');
assert(!games.includes('pkr-no-ticket-index'),'Decorative numbered ticket must not return');
assert(css.includes('@media(max-width:359px)'),'Smallest phone layout missing');
console.log('PASS PKR Games: official cards, interactive real games, host permissions and no casino imagery');


const ts=require('typescript');
const moduleUnderTest={exports:{}};
new Function('module','exports',ts.transpileModule(read('src/lib/game-hub.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(moduleUnderTest,moduleUnderTest.exports);
const {gameCalendarText}=moduleUnderTest.exports;
const when=Date.parse('2027-01-05T19:00:00+10:00')/1000;
const event={id:'session_test',scheduled_at:when,status:'scheduled',location:'Room; 2, Brisbane\r\nATTENDEE:evil@example.com',password:'secret-value',live_token:'private-token',notes:'private-note'};
const ics=gameCalendarText(event,'Club '+('é'.repeat(90)),when-3600);
assert(ics.includes('DTSTART:20270105T090000Z'),'Calendar export must use the saved time in UTC');
assert(ics.includes('DTSTAMP:20270105T080000Z'));
assert(!ics.includes('\r\nATTENDEE:')&&!ics.includes('secret-value')&&!ics.includes('private-token')&&!ics.includes('private-note'),'Calendar properties and private fields must not leak');
assert(ics.split('\r\n').every(line=>Buffer.byteLength(line,'utf8')<=75),'Calendar lines must fold by octet length');
assert(!ics.includes('DTEND:'),'Do not invent a session duration');
assert.throws(()=>gameCalendarText({...event,status:'settled'},'Club',when));
assert.throws(()=>gameCalendarText({...event,scheduled_at:NaN},'Club',when));
assert.throws(()=>gameCalendarText({...event,id:'x\nBEGIN:VEVENT'},'Club',when));
assert(room.includes("gamesView','tools'")||room.includes("gamesView',view"),'Hosting workspace must be routable');
console.log('PASS PKR Games calendar: saved timestamps, escaped properties, no secrets, folded UTF-8 and invalid records rejected');
