import '../pkr-production-redesign-v2-public.css';
import type {Metadata} from 'next';
import MarketingBrandHeader from '@/components/MarketingBrandHeader';
import {approvedSupportAddress} from '@/lib/billing-journey';
export const metadata:Metadata={title:'PKR help & support',description:'Recover your existing PKR account, set up a first game, and manage your subscription.'};

const guides=[
 {title:'Reconnect without losing records',copy:'Use your existing approved account and the member recovery guide. Do not create a second account or reinstall PKR to resolve an access problem. Check that any offline changes have synced before changing devices.',href:'/mobile-login?help=recover',action:'Account recovery'},
 {title:'Joining a private room',copy:'Ask your host for your personal invitation. Open it on your own device and follow the approval steps. Invited players do not need a paid host subscription.',href:'/mobile-login',action:'Reconnect as a player'},
 {title:'Paid but hosting is not active',copy:'Return to PKR and check your saved subscription status. Do not purchase again while a payment is unresolved. An invoice, completed checkout or payment notification alone does not establish that your saved PKR access has updated.',href:'/account#settings-profile',action:'Check my billing'},
 {title:'Invoices, renewal and cancellation',copy:'Open Account and use Billing, invoices & cancellation for your existing host subscription. Your billing provider shows the current renewal and cancellation details. If you have a refund or disputed-payment concern, ask the operator to review it; do not delete your PKR account to resolve a subscription.',href:'/account#settings-profile',action:'Manage billing'},
 {title:'Saved payment or balance looks wrong',copy:'Open Payments in the correct club, refresh saved records and check the game, direction and recorded status. PKR records obligations and confirmations, not bank transfers. Do not record the same payment again while its saved status is uncertain.',href:'/dashboard',action:'Open my workspace'},
 {title:'A notification did not arrive',copy:'In Account notifications, verify the current installation permission and club registration separately. A test accepted by a push service is not proof the phone received it. Check operating-system settings and the saved notification inbox.',href:'/account/notifications',action:'Check notifications'},
 {title:'Installation and notifications',copy:'PKR can be used in a supported browser. The installation guide explains the optional home-screen shortcut and phone notification setup. Your original account and room records remain the same.',href:'/install',action:'Installation guide'},
 {title:'Create your first game',copy:'Sign in as the host, create a private room, invite your players, then use the room’s Games section to schedule a session. The available game types and seats depend on your saved host access. If offered, the one-time first cash game does not start a paid subscription.',href:'/dashboard',action:'Open my rooms'},
];
export default function SupportPage(){
 const contact=approvedSupportAddress(process.env.NEXT_PUBLIC_PKR_SUPPORT_EMAIL)||'support@mypkr.app';
 return <main className="pkr-marketing-editorial pkr-redesign-v2-public">
  <MarketingBrandHeader/>
  <nav className="pkr-marketing-breadcrumb" aria-label="Breadcrumb"><a href="/">PKR Home</a><span>›</span><span>Help &amp; support</span></nav>
  <header className="pkr-marketing-hero"><span className="pkr-marketing-kicker">PKR CUSTOMER CARE</span><h1>How can we help?</h1><p>Start with the saved account you already have. Hosting, invitations, payments and your recorded game history are separate from each other.</p></header>
  <section className="pkr-marketing-prose" aria-label="Self-service help">
   {guides.map(g=><details key={g.title}><summary>{g.title}<b aria-hidden="true">+</b></summary><p>{g.copy}</p><p><a href={g.href}>{g.action}</a></p></details>)}
  </section>
  <section className="pkr-marketing-prose" aria-labelledby="pkr-contact-help"><span className="pkr-marketing-kicker">FURTHER HELP</span><h2 id="pkr-contact-help">Contact the operator</h2>
   <p>Prepare your account issue, what you were trying to do, when it occurred and whether you were on the web app or installed shortcut. Include the app version from Account → Devices &amp; support if available. Do not share passwords, login codes, player contact lists, card details or private game records.</p>
   <p><a href={'mailto:'+contact+'?subject=PKR%20support'}>Email PKR support</a>. This opens your email application; it does not submit a ticket automatically.</p>
   <p><a href="/privacy">Privacy Policy</a> · <a href="/account/deletion">Account deletion</a> · <a href="/terms">Terms of Service</a> · <a href="/responsible-use">Responsible use and independent help</a></p>
  </section>
 </main>
}
