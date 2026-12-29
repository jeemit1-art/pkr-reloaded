#!/usr/bin/env python3
import importlib.util,unittest
from pathlib import Path
s=importlib.util.spec_from_file_location("cutover",Path(__file__).with_name("publish-cloudflare-production.py"));p=importlib.util.module_from_spec(s);s.loader.exec_module(p)
class Migration(unittest.TestCase):
    def fixture(self):
        d={"deploymentId":"11111111-1111-4111-8111-111111111111","versionId":"22222222-2222-4222-8222-222222222222"}
        return dict(schema=1,main="a"*40,tree="b"*40,stage="c"*40,run="100",attempt="1",artifact="200",digest="d"*64,previous_live="e"*40,previous_api=d,stage_frontend=d,stage_api=d,routing_digest="f"*64,allow_domain_cutover=False)
    def test_scope(self):
        q=self.fixture();self.assertEqual(p.validate(q,q["main"],q["stage"],q["tree"]),q)
        for changes in ({"allow_domain_cutover":"true"},{"allow_new_checkout":True},{"main":"f"*40},{"attempt":"0"}):
            with self.assertRaises(ValueError):p.validate({**q,**changes},q["main"],q["stage"],q["tree"])
    def test_exact_hosting_control_scope(self):
        q=self.fixture();q.update(stage=p.review.HOSTING_STAGE,tree="d"*40)
        def git(*args):
            if args[0]=="ls-remote":return (q["stage"]+" "+p.STAGE) if args[-1]==p.STAGE else q["main"]+" refs/heads/main"
            if args[0]=="status":return ""
            if args[0]=="diff":return "\n".join(sorted(p.review.HOSTING_CONTROL_DIFF))
            if args[1]=="HEAD":return q["main"]
            return p.review.HOSTING_STAGE_TREE if args[1]==q["stage"]+"^{tree}" else q["tree"]
        env={"PKR_HOSTING_MIGRATION_ONLY":"1"}
        p.current(q,git,env)
        with self.assertRaises(RuntimeError):p.current(q,git,{})
        with self.assertRaises(RuntimeError):p.current(q,lambda *x:git(*x)+"\nM\tworker/src/index.ts" if x[0]=="diff" else git(*x),env)
    def test_routing(self):
        q=self.fixture();d={"staging.mypkr.app":{"id":"stage","service":p.m.TARGET,"zone_id":p.m.ZONE}}
        web={"id":"web","name":"mypkr.app","type":"A","content":"216.198.79.1","proxied":False}
        mail={"id":"mail","name":"mypkr.app","type":"MX","content":"mail.fixture"}
        rows=[mail,web];q["routing_digest"]=p.fingerprint(d,rows)
        self.assertEqual(p.before_routing(q,d,rows),web)
        with self.assertRaises(ValueError):p.before_routing(q,d,[web])
        self.assertTrue(p.stable_nonweb(rows,[mail,{**web,"content":"new"}]))
        self.assertFalse(p.stable_nonweb(rows,[web]))
        changed={**d,"mypkr.app":{"id":"live","service":p.TARGET,"zone_id":p.m.ZONE}}
        with self.assertRaises(ValueError):p.before_routing({**q,"routing_digest":p.fingerprint(changed,rows)},changed,rows)
if __name__=="__main__":unittest.main()
