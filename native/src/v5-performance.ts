/** Native projection of the approved V5 cumulative performance SVG.
 * Input is already identity-verified saved results in integer cents.
 * Never create an apparent complete curve when records are missing. */
export function v5TrendGeometry(rows:{date:number;net:number}[],compact:boolean){
 if(!rows.length||rows.some(r=>!Number.isSafeInteger(r.date)||!Number.isSafeInteger(r.net)))return null;
 const list=[...rows].sort((a,b)=>a.date-b.date);
 const values=[0];let running=0,min=0,max=0;
 for(const row of list){running+=row.net;if(!Number.isSafeInteger(running))return null;values.push(running);min=Math.min(min,running);max=Math.max(max,running)}
 if(!Number.isSafeInteger(max-min))return null;
 const step=Math.max(5000,Math.ceil((max-min)/4/5000)*5000),low=Math.floor(min/step)*step,high=Math.max(low+step,Math.ceil(max/step)*step);
 if(![step,low,high,high-low].every(Number.isSafeInteger)||high<=low)return null;
 const width=compact?340:560,height=compact?214:230,left=compact?58:66,right=14,top=18,bottom=30;
 const x=(i:number)=>left+(width-left-right)*i/(values.length-1),y=(value:number)=>top+(high-value)/(high-low)*(height-top-bottom);
 const ticks:{value:number;y:number}[]=[];
 for(let v=low;v<=high;v+=step){ticks.push({value:v,y:y(v)});if(ticks.length>8)return null}
 const points=values.map((value,i)=>({x:x(i),y:y(value),value,date:list[Math.max(0,i-1)].date}));
 const labelIndices=[...new Set([0,Math.floor((values.length-1)/2),values.length-1])];
 return {width,height,left,right,zero:y(0),ticks,points,labelIndices,net:running,count:list.length};
}
