// Exact reference CSS colours, scoped to presentation outside game sessions.
import {palettes,type Mode,type Palette} from './theme-tokens.ts';
export const referencePalettes:Record<Mode,Palette>={
 dark:{bg:'#0b0f17',chrome:'#0e1520',paper:'#141d2a',raised:'#1b2737',ink:'#f2f5f8',muted:'#a6b4c5',line:'#293747',accent:'#c7ff3a',accentText:'#142011',positive:'#71dca5',negative:'#ffa097',navy:palettes.dark.navy,accentOnSurface:'#c7ff3a',soft:'#1b2737',chromeInk:'#f2f5f8',chromeMuted:'#a6b4c5',selected:'#1b2737',selectedInk:'#c7ff3a',field:'#0b0f17',link:'#a6b4c5'},
 light:{bg:'#f4f6f8',chrome:'#ffffff',paper:'#ffffff',raised:'#eaf0f3',ink:'#172433',muted:'#516277',line:'#dce3e9',accent:'#b7ed39',accentText:'#172413',positive:'#19754a',negative:'#ad4340',navy:palettes.light.navy,accentOnSurface:'#375a13',soft:'#eaf0f3',chromeInk:'#172433',chromeMuted:'#516277',selected:'#e8efde',selectedInk:'#375a13',field:'#f4f6f8',link:'#516277'}
};
export const isReferencePalette=(p:Palette)=>p===referencePalettes.dark||p===referencePalettes.light;
export const presentationPalette=(mode:Mode,enabled:boolean)=>enabled?referencePalettes[mode]:palettes[mode];
export function keepOriginalPresentation(lost:boolean,screen:string,gameView:string,manager:boolean){
 // HostWorkspace may select an active game internally even while the parent
 // snapshot is scheduled. Protect the whole session view conservatively.
 return lost||screen==='games'&&(gameView==='sessions'||gameView==='tools'&&!manager);
}
export function referenceLayout(width:number){
 const compact=width<=360,mobile=width<=820,medium=width<=1120;
 const sidebar=mobile?0:222,contentPadding=compact?12:mobile?16:medium?22:28;
 const contentWidth=Math.max(0,Math.min(1240,width-sidebar-2*contentPadding));
 return {compact,mobile,medium,sidebar,contentPadding,contentWidth,columns:mobile?2:4,
 headerHeight:mobile?62:64,headerPadding:compact?9:mobile?13:25,bottomHeight:64,
 topPadding:mobile?19:medium?23:28,bottomPadding:mobile?24:medium?32:38,
 gap:mobile?19:23,panelPadding:compact?12:mobile?14:17,
 titleSize:compact?25:mobile?28:Math.min(36,Math.max(28,Math.round(width*.03))),
 heroHeight:mobile?236:medium?255:266,heroPadding:mobile?15:21,
 heroTitle:compact?24:mobile?27:Math.min(34,Math.max(25,Math.round(width*.031))),
 metricHeight:mobile?90:102,metricPadding:mobile?13:15,metricGap:10,
 rowHeight:mobile?66:69,dateWidth:mobile?40:45,dateHeight:mobile?46:49,
 recordGap:mobile?13:15,brandWidth:compact?63:mobile?76:101,accountIndex:220};
}
export function metricWidth(width:number,columns:number,gap=10){return Math.max(0,Math.floor((width-gap*(columns-1))/columns))}
