// An approved club photo takes priority. A deliberately selected emoji
// is kept; otherwise try the linked account photo before initials.
export function avatarSources(primary?:string|null,linked?:string|null,emoji?:string|null){
 const valid=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=50000&&(/^(https:\/\/)/i.test(s)||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(s)||/^\/(?!\/)/.test(s)||/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s));
 return [...new Set([primary,emoji?null:linked].filter(valid))];
}
export function avatarInitials(name:string){return name.trim().split(/\s+/).slice(0,2).map(n=>Array.from(n)[0]||'').join('').toUpperCase()||'?'}
