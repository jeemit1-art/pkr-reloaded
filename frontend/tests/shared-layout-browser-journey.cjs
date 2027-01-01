'use strict';
// Every compiled-browser consumer (including launch screenshots and legacy
// transport tests) uses the real host preview/explicit-save UI. No direct
// fixture mutation, automatic save, or bypass of the persisted layout check.
const assert=require('node:assert/strict');
async function reviewAndSaveLayout(setting,mode){
 assert(['command','live'].includes(mode),'Unknown layout mode');
 const title=mode==='live'?'Live Poker':'Command Centre';
 const choices=setting.getByRole('group',{name:'Poker room appearance choices'});
 await choices.locator('button[aria-pressed="true"]').waitFor({state:'visible'});
 const before=await setting.getAttribute('data-layout');
 assert(['command','live'].includes(before),'Saved club layout must be verified before preview');
 const choice=choices.getByRole('button',{name:new RegExp(title)});
 if(before===mode){assert.equal(await choice.getAttribute('aria-pressed'),'true');return false}
 await choice.click();
 const preview=setting.getByRole('region',{name:'Dashboard layout preview'});
 await preview.getByText('Unsaved preview: '+title,{exact:true}).waitFor();
 assert.equal(await setting.getAttribute('data-layout'),before,'Preview must not change saved layout');
 assert.equal(await choice.getAttribute('aria-pressed'),'true');
 await preview.getByRole('button',{name:'Save shared layout',exact:true}).click();
 await setting.getByRole('status').filter({hasText:title+' saved for this club'}).waitFor();
 assert.equal(await setting.getAttribute('data-layout'),mode);
 assert.equal(await choice.getAttribute('aria-pressed'),'true');
 assert.equal(await preview.getByRole('button',{name:'Save shared layout',exact:true}).count(),0);
 return true;
}
module.exports={reviewAndSaveLayout};
