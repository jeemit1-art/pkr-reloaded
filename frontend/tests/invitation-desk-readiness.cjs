'use strict';
// Wait for the selected, populated RSVP workspace after the real fixture
// requests settle. Keep exact row/value assertions in each original caller.
const {drainFixtureRequests}=require('./fixture-request-drain.cjs');
async function waitForInvitationDesk(page,gameId){
 await drainFixtureRequests(page);
 await page.waitForFunction(id=>{
  const root=document.querySelector('[data-testid="game-night-hub"]');
  if(!root||root.querySelector('.pkr-invite-loading'))return false;
  const picker=root.querySelector('select[aria-label="Choose game night"]');
  return picker?.value===id&&root.querySelectorAll('.pkr-invite-stats > button').length===4&&
   !!root.querySelector('.pkr-invite-roster');
 },gameId,{timeout:12000});
}
module.exports={waitForInvitationDesk};
