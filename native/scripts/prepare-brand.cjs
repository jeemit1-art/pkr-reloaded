'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Resvg}=require('@resvg/resvg-js');
const assets=path.resolve(__dirname,'../assets');
for(const [name,width] of [['pkr-icon',1024],['pkr-adaptive-icon',1024],['pkr-wordmark-dark',666],['pkr-wordmark-light',666]]){
 const svg=fs.readFileSync(path.join(assets,name+'.svg'),'utf8');
 const buffer=new Resvg(svg,{fitTo:{mode:'width',value:width}}).render().asPng();
 fs.writeFileSync(path.join(assets,name+'.png'),buffer);
 console.log('Prepared official '+name+' at '+width+'px');
}
