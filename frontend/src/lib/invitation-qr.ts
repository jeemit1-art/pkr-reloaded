// Fixed QR Model 2 v8-L, byte mode, mask 0. Local-only, ASCII PKR links <=192 bytes.
export function inviteQr(value:string):boolean[][] {
 const N=49,V=8,DATA=194,BLOCK=97,ECC=24;
 if(typeof value!=='string'||!value.length||value.length>192||/[^\x20-\x7e]/.test(value))throw Error('Unsupported invitation QR payload');
 const bits:number[]=[];const append=(n:number,len:number)=>{for(let i=len-1;i>=0;i--)bits.push((n>>>i)&1)};
 append(4,4);append(value.length,8);for(let i=0;i<value.length;i++)append(value.charCodeAt(i),8);append(0,Math.min(4,DATA*8-bits.length));while(bits.length%8)bits.push(0);
 const bytes:number[]=[];for(let i=0;i<bits.length;i+=8)bytes.push(bits.slice(i,i+8).reduce((n,b)=>(n<<1)|b,0));while(bytes.length<DATA)bytes.push((bytes.length-bits.length/8)%2===0?236:17);
 const gf=(a:number,b:number)=>{let p=0;for(let i=0;i<8;i++){if(b&1)p^=a;b>>>=1;a<<=1;if(a&256)a^=0x11d}return p};
 let generator=[1],root=1;for(let i=0;i<ECC;i++){const next=Array<number>(generator.length+1).fill(0);for(let j=0;j<generator.length;j++){next[j]^=generator[j];next[j+1]^=gf(generator[j],root)}generator=next;root=gf(root,2)}
 const blocks=[bytes.slice(0,BLOCK),bytes.slice(BLOCK)];const ec=blocks.map(block=>{const rem=[...block,...Array<number>(ECC).fill(0)];for(let i=0;i<BLOCK;i++){const f=rem[i];if(f)for(let j=0;j<generator.length;j++)rem[i+j]^=gf(generator[j],f)}return rem.slice(BLOCK)});
 const data:number[]=[];for(let i=0;i<BLOCK;i++)for(const b of blocks)data.push(b[i]);for(let i=0;i<ECC;i++)for(const b of ec)data.push(b[i]);
 const m:(boolean|null)[][]=Array.from({length:N},()=>Array<boolean|null>(N).fill(null));
 const finder=(row:number,col:number)=>{for(let r=-1;r<=7;r++)for(let c=-1;c<=7;c++){const y=row+r,x=col+c;if(y<0||y>=N||x<0||x>=N)continue;m[y][x]=(r>=0&&r<=6&&(c===0||c===6))||(c>=0&&c<=6&&(r===0||r===6))||(r>=2&&r<=4&&c>=2&&c<=4)}};
 finder(0,0);finder(N-7,0);finder(0,N-7);
 for(const y of [6,24,42])for(const x of [6,24,42])if(m[y][x]===null)for(let r=-2;r<=2;r++)for(let c=-2;c<=2;c++)m[y+r][x+c]=Math.abs(r)===2||Math.abs(c)===2||(r===0&&c===0);
 for(let i=8;i<N-8;i++){if(m[i][6]===null)m[i][6]=i%2===0;if(m[6][i]===null)m[6][i]=i%2===0}
 const degree=(x:number)=>31-Math.clz32(x);const bch=(value:number,shift:number,poly:number)=>{let d=value<<shift;while(d&&degree(d)>=degree(poly))d^=poly<<(degree(d)-degree(poly));return (value<<shift)|d};
 const version=bch(V,12,0x1f25),format=bch(8,10,0x537)^0x5412;
 for(let i=0;i<18;i++){const bit=!!((version>>>i)&1);m[Math.floor(i/3)][i%3+N-11]=bit;m[i%3+N-11][Math.floor(i/3)]=bit}
 for(let i=0;i<15;i++){const bit=!!((format>>>i)&1);m[i<6?i:i<8?i+1:N-15+i][8]=bit;m[8][i<8?N-i-1:i===8?7:14-i]=bit}m[N-8][8]=true;
 let row=N-1,inc=-1,k=0;for(let col=N-1;col>0;col-=2){if(col===6)col--;while(true){for(const x of [col,col-1])if(m[row][x]===null){const dark=k<data.length*8?!!((data[k>>>3]>>>(7-(k&7)))&1):false;m[row][x]=dark!==((row+x)%2===0);k++}row+=inc;if(row<0||row>=N){row-=inc;inc=-inc;break}}}
 if(m.some(r=>r.some(v=>v===null)))throw Error('Incomplete invitation QR');return m.map(r=>r.map(v=>!!v));
}
