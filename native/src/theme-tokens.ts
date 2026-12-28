// Original Power Play identity: same semantic palette as the web staging rebuild.
export type Mode='dark'|'light';
export type Appearance='dark'|'light'|'system';
export const brand={midnight:'#0B0D14',citron:'#C7FF3A',paper:'#F5F5EF',slate:'#18243A',panel:'#121B2B',border:'#29354A'} as const;
export const palettes={
 dark:{bg:brand.midnight,paper:brand.panel,ink:brand.paper,navy:brand.slate,muted:'#A5B2C7',line:brand.border,accent:brand.citron,accentText:brand.midnight,accentOnSurface:brand.citron,soft:'#18243A',positive:'#47D6A1',negative:'#FF837D',chrome:'#0E1420',chromeInk:brand.paper,chromeMuted:'#A5B2C7',selected:'#18243A',selectedInk:brand.citron,field:'#18243A',raised:'#18243A',link:brand.citron},
 light:{bg:'#F5F3EC',paper:'#FFFFFF',ink:'#122039',navy:brand.slate,muted:'#465B77',line:'#D1D9E5',accent:brand.citron,accentText:brand.midnight,accentOnSurface:'#334155',soft:'#E9EDF4',positive:'#097647',negative:'#B92740',chrome:'#FFFFFF',chromeInk:'#122039',chromeMuted:'#465B77',selected:'#E9EDF4',selectedInk:'#334155',field:'#E9EDF4',raised:'#E9EDF4',link:'#334155'}
} satisfies Record<Mode,Record<string,string>>;
// Structural type for the separate non-game reference palette; values above are unchanged.
export type Palette=Record<keyof typeof palettes[Mode],string>;
export const validAppearance=(v:unknown):v is Appearance=>v==='dark'||v==='light'||v==='system';
export const resolveAppearance=(v:Appearance,device:'dark'|'light'|null|undefined):Mode=>v==='system'?(device==='dark'?'dark':'light'):v;
