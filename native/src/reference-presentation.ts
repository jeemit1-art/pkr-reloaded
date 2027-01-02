// Exact reference CSS colours, scoped to presentation outside game sessions.
import {palettes,type Mode,type Palette} from './theme-tokens.ts';
export const referencePalettes:Record<Mode,Palette>={
 dark:{bg:'#0d1627',chrome:'#141f32',paper:'#141f32',raised:'#1a2940',ink:'#f0f4fb',muted:'#a9b7cd',line:'#2b3b51',accent:'#d5f96a',accentText:'#17220a',positive:'#9ee6b3',negative:'#ffaba5',navy:'#1a2940',accentOnSurface:'#d5f96a',soft:'#1a2940',chromeInk:'#f0f4fb',chromeMuted:'#a9b7cd',selected:'#1a2940',selectedInk:'#d5f96a',field:'#141f32',link:'#b6d4ff'},
 light:{bg:'#f0f4f9',chrome:'#ffffff',paper:'#ffffff',raised:'#e7edf6',ink:'#172238',muted:'#4c5d73',line:'#cbd5e1',accent:'#396417',accentText:'#ffffff',positive:'#17673d',negative:'#a12c26',navy:'#e7edf6',accentOnSurface:'#396417',soft:'#e7edf6',chromeInk:'#172238',chromeMuted:'#4c5d73',selected:'#e7edf6',selectedInk:'#396417',field:'#ffffff',link:'#174d91'}
};
export const isReferencePalette=(p:Palette)=>p===referencePalettes.dark||p===referencePalettes.light;
export const presentationPalette=(mode:Mode,enabled:boolean)=>enabled?referencePalettes[mode]:palettes[mode];
export function keepOriginalPresentation(lost:boolean,screen:string,gameView:string,manager:boolean){
 // HostWorkspace may select an active game internally even while the parent
 // snapshot is scheduled. Protect the whole session view conservatively.
 return lost||screen==='games'&&(gameView==='sessions'||gameView==='tools'&&!manager);
}
export function referenceLayout(width:number){
 const compact=width<=360,mobile=width<=680,medium=width<=1000;
 const sidebar=mobile?0:medium?172:208,contentPadding=mobile?16:medium?22:32;
 const contentWidth=Math.max(0,Math.min(1240,width-sidebar-2*contentPadding));
 return {compact,mobile,medium,sidebar,contentPadding,contentWidth,columns:mobile?2:4,
 headerHeight:mobile?62:72,headerPadding:compact?9:mobile?13:25,bottomHeight:64,
 topPadding:mobile?19:medium?23:28,bottomPadding:mobile?24:medium?32:38,
 gap:mobile?19:23,panelPadding:compact?12:mobile?14:17,
 titleSize:mobile?26:28,
 heroHeight:mobile?184:184,heroPadding:mobile?16:20,
 heroTitle:compact?24:mobile?27:Math.min(34,Math.max(25,Math.round(width*.031))),
 metricHeight:mobile?90:102,metricPadding:mobile?13:15,metricGap:10,
 rowHeight:62,dateWidth:mobile?40:45,dateHeight:mobile?46:49,
 recordGap:mobile?13:15,brandWidth:compact?63:mobile?76:101,accountIndex:220};
}
export function metricWidth(width:number,columns:number,gap=10){return Math.max(0,Math.floor((width-gap*(columns-1))/columns))}
