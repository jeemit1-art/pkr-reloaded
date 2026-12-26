import styles from './ProductWorkspace.module.css';
/** Decorative table illustration only. No invented players, counts or bank. */
export default function TableArtwork(){
 return <svg className={styles.tableArtwork} viewBox="0 0 390 280" fill="none" aria-hidden="true" focusable="false">
  <ellipse cx="195" cy="144" rx="178" ry="107" fill="#0B1320" opacity=".48"/>
  <ellipse cx="195" cy="133" rx="172" ry="102" fill="#18243A" stroke="#607594" strokeWidth="3"/>
  <ellipse cx="195" cy="133" rx="159" ry="89" fill="#123C3A" stroke="#527570" strokeWidth="1.5"/>
  <ellipse cx="195" cy="133" rx="142" ry="74" stroke="#A7C5C5" strokeOpacity=".34" strokeDasharray="3 5"/>
  <g fill="#C7FF3A" opacity=".7"><path d="M195 110c-7 9-21 17-21 28 0 13 16 16 21 5 5 11 21 8 21-5 0-11-14-19-21-28Z"/><path d="M195 139c0 9-5 15-10 20h20c-5-5-10-11-10-20Z"/></g>
  <g fill="#1C2D42" stroke="#6A809A" strokeWidth="1.5">
   {[0,1,2,3,4,5,6,7].map(i=>{const angle=(i*45-90)*Math.PI/180;return <circle key={i} cx={195+Math.cos(angle)*174} cy={133+Math.sin(angle)*100} r="17"/>})}
  </g>
  <g fill="#C7FF3A" opacity=".45"><circle cx="33" cy="133" r="3"/><circle cx="195" cy="35" r="3"/><circle cx="357" cy="133" r="3"/><circle cx="195" cy="231" r="3"/></g>
 </svg>;
}
