import React from 'react';
import {createRoot} from 'react-dom/client';
import {StagingWorkspace} from './review-markers';
import {disposeStagingRootOnExit} from './review-marker-lifecycle';
import {normalizeStagingReviewQuery,cleanReviewPath} from './review-marker-query';
import {sameOriginReview,reviewPath} from '../app/review-scope';
import '../app/workspace.css';
import './font.css';
const mount=document.getElementById('pkr-review-root');
if(!mount)throw Error('Staging review mount missing');
const origin=window.location.origin,query=new URLSearchParams(location.search);
const allowed=origin==='https://staging.mypkr.app'||origin==='http://127.0.0.1:3000';
const cleanQuery=normalizeStagingReviewQuery(query);
if(!sameOriginReview||!allowed||location.pathname!==reviewPath||cleanQuery===null){
 // No authentication code redemption, token transfer or API requests on an
 // unexpected origin/path. Never persist the incoming query.
 if(location.search)history.replaceState(null,'',location.pathname);
 createRoot(mount).render(<main className="access"><section className="panel"><h1>Staging review unavailable</h1><p>Open the protected staging review directly. No account records were loaded.</p><a className="btn" href="https://staging.mypkr.app/pkr-review/index.html">Open staging review</a><a className="btn" href="https://staging.mypkr.app/dashboard">Open staging dashboard</a></section></main>);
}else{
 // Strip only known non-functional tracking keys before any account reads.
 // Preserve permitted room/alerts/review values and the existing section hash.
 const search=cleanQuery.toString();
 if(search!==query.toString()){
  // Use a normal same-origin canonical navigation before the React root is
  // mounted. Never rewrite a mounted document's history for presentation.
  location.replace(cleanReviewPath(new URL(location.href),cleanQuery));
 }else{
  const root=createRoot(mount);
  disposeStagingRootOnExit(root);
  root.render(<StagingWorkspace/>);
 }
}
