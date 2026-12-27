'use strict';
const assert=require('node:assert/strict');
// Navigate via the existing account settings, not an extra primary Home card.
async function openCompleteOverview(page){
 const account=page.locator('.pkr-primary-mobile-utility:visible .pkr-primary-account,.v5-desktop-topbar:visible .v5-account');
 await account.waitFor({state:'visible'});await account.click();
 await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
 await page.getByRole('button',{name:/Appearance & club/}).click();
 const link=page.getByRole('link',{name:'Open complete overview',exact:true});
 await link.waitFor({state:'visible'});await link.click();await page.waitForURL('**/dashboard?home=full');
 assert.equal(new URL(page.url()).searchParams.get('home'),'full');
}
module.exports={openCompleteOverview};
