import type {Metadata} from 'next';
import LegalDocument from '@/components/LegalDocument';
export const metadata:Metadata={title:'PKR responsible use',description:'Adult-only lawful use, safety and independent support.'};
export default function ResponsibleUse(){return <LegalDocument title="Responsible use">
 <h2>For adults and lawful use only</h2><p>PKR is intended for people aged 18 and over. It provides private game-management and record-keeping software, not online gambling or a financial payment service. Laws differ by jurisdiction. Do not use the service to organise unlawful activity or to invite minors.</p>
 <h2>Keep play within your limits</h2><p>Do not participate when it causes financial harm, distress or conflict. You can choose not to play, leave a game, take a break or mute notifications. Do not borrow to play or try to recover losses by continuing. A game result or recorded balance is not a reason to keep playing.</p>
 <h2>Independent help in Australia</h2><p>Free, confidential support is available through <a href="https://www.gamblinghelponline.org.au/immediate-help">Gambling Help Online</a> or the Gambling Helpline on <a href="tel:1800858858">1800 858 858</a>, 24 hours a day.</p>
 <h2>Account and notification options</h2><p><a href="/account#settings-notifications">Manage notifications</a>, <a href="/account/deletion">request account deletion</a> or <a href="/support">get account support</a>. Do not treat deleting an account as a substitute for resolving any existing subscription or shared records.</p>
 </LegalDocument>}
