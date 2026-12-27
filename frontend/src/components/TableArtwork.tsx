'use client';
import {useId} from 'react';
import styles from './ProductWorkspace.module.css';
/** Direct port of approved V5 tableArt. Decorative only: seat numbers and
 * chips in this drawing do not represent real players or live balances. */
export default function TableArtwork(){
 const key=useId().replace(/[^a-zA-Z0-9]/g,'');
 return <svg className={styles.tableArtwork+' v5-table-art'} viewBox="0 0 440 330" aria-label="Illustration of a nine-seat poker table" role="img" focusable="false">
 <defs><radialGradient id={'felt'+key}><stop stopColor="#226158"/><stop offset="1" stopColor="#153b3d"/></radialGradient><linearGradient id={'rail'+key} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#667e9d"/><stop offset=".4" stopColor="#253d5e"/><stop offset="1" stopColor="#526d8f"/></linearGradient></defs>
 <g transform="translate(220 165) rotate(-24)"><ellipse rx="194" ry="100" fill="#05090e" opacity=".55" transform="translate(0 17)"/><ellipse rx="194" ry="100" fill={'url(#rail'+key+')'}/><ellipse rx="181" ry="88" fill="#0d1725" stroke="#6b809f" strokeWidth="1.3"/><ellipse rx="164" ry="73" fill={'url(#felt'+key+')'} stroke="#7da798" strokeOpacity=".4" strokeWidth="1.4"/><ellipse rx="142" ry="56" fill="none" stroke="#b4dfbf" strokeOpacity=".23" strokeDasharray="3 5"/><g fill="#a1c7bd" opacity=".22"><path d="M0-29c-8 11-24 19-24 30 0 14 17 18 22 6l-7 22h18l-7-22c5 12 22 8 22-6C24-10 8-18 0-29z"/></g><g transform="translate(-25 -10) rotate(8)"><rect width="24" height="35" rx="3" fill="#edf4ed"/><text x="6" y="13" fill="#142230" fontSize="9" fontWeight="700">A</text><text x="9" y="25" fill="#142230" fontSize="13">♠</text></g><g transform="translate(1 -12) rotate(-8)"><rect width="24" height="35" rx="3" fill="#edf4ed"/><text x="6" y="13" fill="#a32f43" fontSize="9" fontWeight="700">K</text><text x="8" y="25" fill="#a32f43" fontSize="13">♥</text></g>
 {Array.from({length:9},(_,i)=>{const a=-Math.PI/2+i*Math.PI*2/9;return <g key={i} transform={'translate('+Math.cos(a)*185+' '+Math.sin(a)*89+')'}><circle r="14" fill="#0d1725" stroke={i===7?'#c7ff3a':'#7692b1'} strokeWidth={i===7?2:1}/><circle r="9" fill={i===7?'#c7ff3a':'#334d6c'}/><text transform="rotate(24)" textAnchor="middle" y="3" fontSize="7" fontWeight="700" fill={i===7?'#0b0d14':'#f5f5ef'}>{i+1}</text></g>})}
 <g transform="translate(110 25)"><circle cy="8" r="12" fill="#07131d"/><circle r="12" fill="#c7ff3a" stroke="#718e32" strokeWidth="2"/><circle r="7" fill="none" stroke="#142230" strokeDasharray="4 3"/></g><g transform="translate(-104 -22)"><circle cy="7" r="10" fill="#07131d"/><circle r="10" fill="#47b9ff" stroke="#265b8c" strokeWidth="2"/></g></g>
 </svg>;
}
