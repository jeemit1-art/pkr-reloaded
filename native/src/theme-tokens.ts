// Matched to the final approved web layers pkr-night-is-on.css,
// pkr-night-light.css, pkr-palette-unified.css and pkr-full-width-pages.css.
// Brand blue/coral are in official artwork only; financial semantics stay separate.
export type Mode='dark'|'light';
export type Appearance='dark'|'light'|'system';
export const brand={midnight:'#0B0D14',citron:'#C7FF3A',paper:'#F5F5EF',slate:'#18243A',panel:'#151D2E',border:'#415779'} as const;
export const palettes={
 dark:{bg:brand.midnight,paper:brand.panel,ink:brand.paper,navy:brand.slate,muted:'#C0CBDF',line:brand.border,accent:brand.citron,accentText:brand.midnight,accentOnSurface:brand.citron,soft:'#1D2940',positive:'#2ACB91',negative:'#FF7468',chrome:'#0D1424',chromeInk:brand.paper,chromeMuted:'#C0CBDF',selected:brand.slate,selectedInk:brand.citron,field:'#1D2940',raised:'#1D2940',link:brand.citron},
 light:{bg:brand.paper,paper:'#FFFFFF',ink:'#121B2D',navy:brand.slate,muted:'#4D5F79',line:'#BCC9DF',accent:brand.citron,accentText:brand.midnight,accentOnSurface:'#355E00',soft:'#EAF0F8',positive:'#097647',negative:'#B92740',chrome:'#E7EDF7',chromeInk:'#121B2D',chromeMuted:'#344963',selected:brand.slate,selectedInk:brand.paper,field:'#F1F4FA',raised:'#EAF0F8',link:'#344D7C'}
} satisfies Record<Mode,Record<string,string>>;
export type Palette=typeof palettes[Mode];
export const validAppearance=(v:unknown):v is Appearance=>v==='dark'||v==='light'||v==='system';
export const resolveAppearance=(v:Appearance,device:'dark'|'light'|null|undefined):Mode=>v==='system'?(device==='dark'?'dark':'light'):v;
