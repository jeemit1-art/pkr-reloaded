import {describe,it,expect} from 'vitest';
import {childPrefix,quickRoot,quickInternal,quickOpen,QUICK_JOIN_EXPIRY,normalInvitationsSql} from './quick-join';
describe('club Quick Join reserved identifiers and scope',()=>{
 const id='qjr-12345678-1234-1234-1234-123456789abc';
 it('recognises only internal root markers',()=>{expect(quickRoot({id,recipient_name:'Club Quick Join QR'})).toBe(true);expect(quickRoot({id:'ordinary-invitation',recipient_name:'Club Quick Join QR'})).toBe(false);expect(quickRoot({id,recipient_name:'Group invitation'})).toBe(false)});
 it('separates permanent root and per-account request identifiers',()=>{expect(childPrefix(id)).toBe('qjc-12345678-1234-1234-1234-123456789abc-');expect(quickInternal(id)).toBe(true);expect(quickInternal(childPrefix(id)+'abc')).toBe(true);expect(quickInternal('normal')).toBe(false);expect(normalInvitationsSql).toContain("'qjr-','qjc-'")});
 it('fails closed for revoked, expired or inactive clubs',()=>{const r={revoked_at:null,event_status:'active',expires_at:QUICK_JOIN_EXPIRY};expect(quickOpen(r,1)).toBe(true);expect(quickOpen({...r,revoked_at:2},3)).toBe(false);expect(quickOpen({...r,event_status:'ended'},1)).toBe(false);expect(quickOpen(r,QUICK_JOIN_EXPIRY)).toBe(false)});
});
