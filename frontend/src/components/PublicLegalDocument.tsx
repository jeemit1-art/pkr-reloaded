import type {ReactNode} from 'react';
import MarketingBrandHeader from '@/components/MarketingBrandHeader';
export default function PublicLegalDocument({title,children}:{title:string;children:ReactNode}){
 return <main className="pkr-marketing-editorial">
  <MarketingBrandHeader/>
  <nav className="pkr-marketing-breadcrumb" aria-label="Breadcrumb"><a href="/">PKR Home</a><span>›</span><span>{title}</span></nav>
  <header className="pkr-marketing-hero"><span className="pkr-marketing-kicker">PKR SERVICE INFORMATION</span><h1>{title}</h1><p>Last updated 25 December 2026</p></header>
  <article className="pkr-marketing-prose">
   <h2>About PKR</h2><p>PKR is operated by Indi4 Pty Ltd (ABN 81 144 078 053), 8 Bentleigh Street, Calamvale QLD 4116, Australia. PKR helps adults organise and maintain records of privately arranged, in-person poker games, including buy-ins, cash-outs, tournament results and settlement calculations. PKR does not conduct online poker games, accept wagers or hold or transfer player funds.</p>
   {children}
   <h2>Contact us</h2><p>Indi4 Pty Ltd, 8 Bentleigh Street, Calamvale QLD 4116, Australia. Email <a href="mailto:support@mypkr.app">support@mypkr.app</a> for support, privacy questions, complaints or account deletion requests.</p>
   <p><a href="/">PKR home</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a> · <a href="/responsible-use">Responsible use</a> · <a href="/account/deletion">Account deletion</a> · <a href="/support">Help &amp; support</a></p>
  </article>
 </main>
}
