import React from 'react';
import {createRoot} from 'react-dom/client';
import Workspace from '../app/workspace';
import {productionWorkspace,sameOriginReview,workspaceOrigin,reviewPath} from '../app/review-scope';
import '../app/workspace.css';
import '../staging/font.css';
const mount=document.getElementById('pkr-review-root');
if(!mount)throw Error('Workspace mount missing');
const q=new URLSearchParams(location.search);
if(!productionWorkspace||!sameOriginReview||location.origin!==workspaceOrigin||location.pathname!==reviewPath||!Array.from(q.keys()).every(k=>['room','alerts'].includes(k))){
 if(location.search)history.replaceState(null,'',location.pathname);
 createRoot(mount).render(<main className="access"><section className="panel"><h1>Workspace unavailable</h1><p>No account records were loaded.</p></section></main>);
}else createRoot(mount).render(<Workspace/>);
