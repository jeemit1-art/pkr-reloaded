import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useState} from 'react';
import {StyleSheet,Text,TextInput,View} from 'react-native';
import {Action} from './NativeWorkspace';
import {editStages,stageSummary} from './tournament-records';

type Props={value:string;disabled:boolean;change:(value:string)=>void};
function duration(seconds:number){
 const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
 return [hours&&hours+'h',minutes&&minutes+'m',seconds%60&&seconds%60+'s'].filter(Boolean).join(' ');
}
export function StageEditor({value,disabled,change}:Props){
 const {s,palette}=useThemeStyles(styles);

 const [selected,select]=useState(0);
 const rows=value.split('\n'),index=Math.min(selected,rows.length-1);
 const {rounds,breaks,total}=stageSummary(value);
 const update=(action:'round'|'break'|'remove')=>{
  change(editStages(value,index,action));
  select(action==='remove'?Math.max(0,index-1):index+1);
 };
 return <View style={s.stack}>
  <Text style={s.title}>Blind structure</Text>
  <Text style={s.body}>{rounds} playing · {breaks} breaks · {total===null?'Check durations':duration(total)+' including breaks'}</Text>
  {rows.map((row,i)=>{
   const parts=row.split(','),rest=parts[0]==='break';
   const fields=rest?['','Duration (seconds)']:['Small blind','Big blind','Ante','Duration (seconds)'];
   const seconds=Number(parts.at(-1));
   const title='Stage '+(i+1)+'  ·  '+(rest?'Break':(parts[0]||'–')+' / '+(parts[1]||'–')+'  ·  Ante '+(parts[2]||'0'))+'  ·  '+(seconds>=30&&seconds<=7200?duration(seconds):'Check time');
   if(i!==index)return <Action key={i} label={title} secondary disabled={disabled} onPress={()=>select(i)}/>;
   return <View key={i} style={s.box}>
    <Text style={s.title}>{title}</Text>
    <View style={s.row}>{fields.map((label,j)=>label?<View key={label} style={s.field}>
     <Text style={s.body}>{label}</Text>
     <TextInput accessibilityLabel={'Stage '+(i+1)+' '+label} keyboardType="number-pad" style={s.input}
      editable={!disabled} value={parts[j]} onChangeText={v=>{
       if(!/^\d{0,10}$/.test(v))return;
       const next=parts.slice();next[j]=v;
       change(rows.map((old,k)=>k===i?next.join(','):old).join('\n'));
      }}/>
    </View>:null)}</View>
    <Text style={s.body}>Insert after this stage. A new round copies the previous blinds and duration.</Text>
    <View style={s.row}>
     <Action label="Add round" secondary disabled={disabled||rows.length>=100} onPress={()=>update('round')}/>
     <Action label="Add break" secondary disabled={disabled||rows.length>=100} onPress={()=>update('break')}/>
     <Action label="Remove stage" secondary disabled={disabled||rows.length===1||(!rest&&rounds===1)} onPress={()=>update('remove')}/>
    </View>
   </View>
  })}
 </View>
}
export function AllocationEditor({value,disabled,change,seats}:Props&{seats:number}){
 const {s,palette}=useThemeStyles(styles);

 const rows=value.split(',');
 const total=rows.reduce((n,v)=>n+Math.round(Number(v)*100),0);
 return <View style={s.stack}>
  <Text style={s.title}>Finishing allocations</Text>
  <Text style={[s.body,{color:total===10000?palette.positive:palette.negative}]}>{(total/100).toFixed(2)}% of 100% allocated</Text>
  <View style={s.row}>{rows.map((v,i)=><View key={i} style={s.field}>
   <Text style={s.body}>Place {i+1} (%)</Text>
   <TextInput accessibilityLabel={'Place '+(i+1)+' percentage'} keyboardType="decimal-pad" editable={!disabled} style={s.input}
    value={v} onChangeText={n=>{if(/^\d{0,3}(\.\d{0,2})?$/.test(n))change(rows.map((old,k)=>i===k?n:old).join(','))}}/>
  </View>)}</View>
  <View style={s.row}>
   <Action secondary label="Add place" disabled={disabled||rows.length>=seats} onPress={()=>change(value+',')}/>
   <Action secondary label="Remove last place" disabled={disabled||rows.length<=1} onPress={()=>change(rows.slice(0,-1).join(','))}/>
  </View>
 </View>
}
const styles=(palette:Palette)=>StyleSheet.create({
 stack:{gap:9},row:{flexDirection:'row',flexWrap:'wrap',gap:8},field:{flexGrow:1,flexBasis:115,gap:4},
 box:{gap:10,borderWidth:1,borderRadius:12,borderColor:palette.line,padding:10},
 title:{color:palette.ink,fontWeight:'800',fontSize:16},body:{fontSize:14,color:palette.muted},
 input:{minHeight:48,padding:11,backgroundColor:palette.bg,color:palette.ink,borderWidth:1,borderColor:palette.line,borderRadius:10,fontSize:16}
});
