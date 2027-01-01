import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationVisit} from '../src/lib/notification-visit.ts';
test('N07 dismissal stays in the visit across navigation, routes and club switching',()=>{
 const v=createNotificationVisit(),a='account-A:club-A',b='account-A:club-B',c='account-B:club-A';
 let events=0;const off=v.subscribe(()=>events++);
 assert.equal(v.isDismissed(a),false);v.dismiss(a);assert.equal(events,1);off();
 assert.equal(v.isDismissed(a),true);assert.equal(v.isDismissed(b),false);assert.equal(v.isDismissed(c),false);
 const nextOff=v.subscribe(()=>events++);v.visibility(true);assert.equal(v.isDismissed(a),true);
 v.visibility(false);assert.equal(v.isDismissed(a),true);nextOff(); // no Home mounted on return
 v.visibility(true);assert.equal(v.isDismissed(a),false);
 v.dismiss(a);v.restored();assert.equal(v.isDismissed(a),false);
});
test('D14 verified registration clears dismissal; a later failure can restore the reminder',()=>{
 const v=createNotificationVisit(),scope='A';
 v.dismiss(scope);v.registered(scope);assert.equal(v.isDismissed(scope),false);
 v.dismiss(scope);v.visibility(false);v.visibility(true);assert.equal(v.isDismissed(scope),false);
});
