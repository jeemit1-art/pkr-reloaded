import type {ReactNode} from 'react';
import MarketingBrandHeader from '@/components/MarketingBrandHeader';
import {approvedSupportAddress,legalPolicyPublished,LEGAL_POLICY_VERSION as VERSION} from '@/lib/billing-journey';
export default function LegalDocument({title,children}:{title:string;children:ReactNode}){
 const operator=process.env.NEXT_PUBLIC_PKR_LEGAL_OPERATOR?.trim();
 const privacyContact=approvedSupportAddress(process.env.NEXT_PUBLIC_PKR_PRIVACY_EMAIL);
 const support=approvedSupportAddress(process.env.NEXT_PUBLIC_PKR_SUPPORT_EMAIL);
 const approved=legalPolicyPublished(process.env.NEXT_PUBLIC_PKR_LEGAL_APPROVED_VERSION,operator,privacyContact,support);
 return <main className="pkr-marketing-editorial">
  <MarketingBrandHeader/>
  <nav className="pkr-marketing-breadcrumb" aria-label="Breadcrumb"><a href="/">PKR Home</a><span>›</span><span>{title}</span></nav>
  <header className="pkr-marketing-hero"><span className="pkr-marketing-kicker">PKR SERVICE INFORMATION</span><h1>{title}</h1><p>Version {VERSION}</p></header>
  <section className="pkr-marketing-prose">
   {!approved?<p role="status"><strong>Pre-launch information:</strong> Commercial subscription terms, retention schedule and operational privacy procedures are subject to final review. This is not a notice that PKR has been approved for commercial or app-store distribution.</p>:<p>Service operator: {operator}.</p>}
   {!approved&&<p>Service operator: Indi4 Pty Ltd (ABN 81 144 078 053).</p>}
   {children}
   <h2>Contact and complaints</h2>
   <p><a href={'mailto:'+(privacyContact||'support@mypkr.app')}>Contact the privacy operator</a> {' '}<a href="/support">Customer support</a>.</p>
   <p><a href="/terms">Subscription terms</a> · <a href="/privacy">Privacy information</a> · <a href="/responsible-use">Responsible use</a> · <a href="/account/deletion">Account deletion</a></p>
  </section>
 </main>
}
