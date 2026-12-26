// Approved Clubhouse colours shared with web canonical roles. Financial gain/loss unchanged.
export type Mode='dark'|'light';
export type Appearance='dark'|'light'|'system';
export const brand={midnight:'#101416',citron:'#B9EBCE',paper:'#F5F5EF',slate:'#14382F',panel:'#1A2224',border:'#303C3E'} as const;
export const palettes={
 dark:{bg:brand.midnight,paper:brand.panel,ink:'#F3F4ED',navy:brand.slate,muted:'#ABB7B7',line:brand.border,accent:brand.citron,accentText:'#142C23',accentOnSurface:brand.citron,soft:'#1C282A',positive:'#2ACB91',negative:'#FF7468',chrome:'#13191B',chromeInk:'#F3F4ED',chromeMuted:'#ABB7B7',selected:'#203D33',selectedInk:brand.citron,field:'#1C282A',raised:'#1C282A',link:brand.citron},
 light:{bg:brand.paper,paper:'#FCFCF7',ink:'#1B2A27',navy:brand.slate,muted:'#52645E',line:'#D4DED5',accent:'#245F48',accentText:'#FFFFFF',accentOnSurface:'#245F48',soft:'#E9EEE8',positive:'#097647',negative:'#B92740',chrome:'#FCFCF7',chromeInk:'#1B2A27',chromeMuted:'#52645E',selected:'#E0EBE2',selectedInk:'#245F48',field:'#E9EEE8',raised:'#E9EEE8',link:'#245F48'}
} satisfies Record<Mode,Record<string,string>>;
export type Palette=typeof palettes[Mode];
export const validAppearance=(v:unknown):v is Appearance=>v==='dark'||v==='light'||v==='system';
export const resolveAppearance=(v:Appearance,device:'dark'|'light'|null|undefined):Mode=>v==='system'?(device==='dark'?'dark':'light'):v;
