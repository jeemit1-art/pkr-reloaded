'use strict';
const assert=require('node:assert/strict');
const target=process.argv[2];
assert(['http://127.0.0.1:3000','https://mypkr.app'].includes(target),'Use only the local test server or exact PKR public domain');
async function get(route){
 const response=await fetch(target+route,{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200,'Public '+route+' must be available without signing in');
 assert.match(response.headers.get('content-type')||'',/text\/html/i);
 return (await response.text()).replace(/&amp;/g,'&');
}
(async()=>{
 const home=await get('/');
 assert.match(home,/<a[^>]*href="\/privacy"[^>]*>Privacy Policy<\/a>/i);
 assert.match(home,/<a[^>]*href="\/terms"[^>]*>Terms of Service<\/a>/i);
 for(const [route,title] of [['/privacy','Privacy Policy'],['/terms','Terms of Service']]){
  const html=await get(route);
  assert.match(html,new RegExp('<h1[^>]*>'+title+'</h1>','i'));
  for(const expected of ['Indi4 Pty Ltd','81 144 078 053','8 Bentleigh Street, Calamvale QLD 4116','support@mypkr.app'])assert(html.includes(expected),route+' missing company/contact information');
  assert.match(html,/href="mailto:support@mypkr\.app/);
  if(route==='/privacy')for(const expected of ['Google sign-in','openid, email and profile','Google account identifier','Google API Services User Data Policy','Retention and deletion','account deletion','Sharing and service providers'])assert(html.includes(expected),'Missing Google data/privacy disclosure '+expected);
 }
 console.log('PASS public homepage, privacy and terms, operator information and Google sign-in disclosures');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
