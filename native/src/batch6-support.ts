// Construct diagnostics only from fixed categories and strictly validated public
// build identifiers. No arbitrary error strings, route URLs, names, account
// IDs, token values, game/payment records, contact details or storage contents.
export const supportAreas=[['installation','Installation and updates'],['invitation','Invitations and joining'],['payments','Saved payments and balances'],['account','Account recovery'],['notifications','Notifications'],['billing','Subscription and billing']] as const;
export const supportIssues=[['unavailable','Unavailable or not loading'],['unexpected','Unexpected saved status'],['interrupted','Interrupted or failed action'],['guidance','Need guidance']] as const;
export type SupportArea=typeof supportAreas[number][0];
export type SupportIssue=typeof supportIssues[number][0];
export function safeSupportSummary(input:{area:unknown;issue:unknown;platform:unknown;environment:unknown;build:unknown},now=Date.now()){
 const area=supportAreas.find(x=>x[0]===input.area),issue=supportIssues.find(x=>x[0]===input.issue);
 const platform=['web','pwa','ios','android'].find(x=>x===input.platform);
 const environment=['production','staging','production-rehearsal','development','unconfigured'].find(x=>x===input.environment);
 if(!area||!issue||!platform||!environment||!Number.isSafeInteger(now)||now<=0)throw Error('Select a supported diagnostic category.');
 const build=typeof input.build==='string'&&(/^[a-f0-9]{40}$/.test(input.build)||/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(input.build))?input.build:'Not verified';
 return ['PKR support summary — review before sharing','Area: '+area[1],'Issue: '+issue[1],'Client: '+platform,'Environment: '+environment,'Build: '+build,'Prepared UTC: '+new Date(now).toISOString(),'No private records or credentials included.'].join('\n');
}
