import type {Metadata} from 'next';
import MarketingBrandHeader from '@/components/MarketingBrandHeader';
export const metadata:Metadata={
 title:'PKR Brand Kit — The Night Is On',
 description:'Approved PKR Power Play logo, bold private-club colours and official share artwork.',
 alternates:{canonical:'/brand'},
};
const assets=[
 {name:'PKR wordmark',img:'/brand/pkr-powerplay-logo.svg',desc:'Power Play wordmark: citron P, silver-white K and electric-blue R with subtle motion accents.'},
 {name:'Compact PKR wordmark',img:'/brand/pkr-powerplay-wordmark-compact.svg',desc:'The original full P, K and R artwork without the tagline, for compact app headers.'},
 {name:'Compact PKR on light',img:'/brand/pkr-powerplay-wordmark-compact-light.svg',desc:'The same compact wordmark with a contrast outline for light surfaces.'},
 {name:'PKR wordmark badge',img:'/brand/pkr-powerplay-wordmark-badge.svg',desc:'Original compact wordmark on a dark backing for club passes, results and coloured panels.'},
 {name:'PKR on light',img:'/brand/pkr-powerplay-logo-light.svg',desc:'Power Play wordmark with dark tagline for light backgrounds.'},
 {name:'The Night Is On campaign',img:'/brand/pkr-night-cover.svg',desc:'Branded social and messaging cover image. No abstract imagery.'},
];
const colours=[['PKR Ink','#0B0D14'],['Wordmark Blue (logo only)','#1046F8'],['Wordmark Coral (logo only)','#FF5A4D'],['PKR Citron','#C7FF3A'],['PKR Paper','#F5F5EF'],['PKR Slate','#18243A'],['PKR Panel','#151D2E'],['PKR Border','#415779']];
export default function BrandHub(){return <main className="pkr-marketing-editorial pkr-no-brand-hub">
 <MarketingBrandHeader/>
 <nav className="pkr-marketing-breadcrumb" aria-label="Breadcrumb"><a href="/">PKR Home</a><span>›</span><span>Brand & media</span></nav>
 <header className="pkr-marketing-hero"><span className="pkr-marketing-kicker">THE OFFICIAL PKR IDENTITY</span><h1>THE NIGHT <em>IS ON.</em></h1><p>A new PKR identity for your private game club. The Power Play identity brings together a citron spade P, silver-white K, electric-blue R and distinctive blue and coral motion accents.</p></header>
 <div className="pkr-brand-hub-grid">{assets.map(asset=><article className="pkr-brand-hub-card" key={asset.img}>
  <figure><img src={asset.img} alt={asset.name} loading="lazy"/></figure>
  <div><h3>{asset.name}</h3><p>{asset.desc}</p><a href={asset.img} download>Download SVG</a></div>
 </article>)}</div>
 <section className="pkr-marketing-prose"><span className="pkr-marketing-kicker">PKR VISUAL SYSTEM</span><h2>YOUR TABLE. <em>YOUR PEOPLE.</em></h2><p>One approved complete PKR wordmark, with full, compact and badge presentations of the same artwork. The isolated P is not an in-app logo. Functional app controls use the same identity while live game records and player avatars remain genuine.</p><div className="pkr-brand-swatches">{colours.map(([label,hex])=><div className="pkr-brand-swatch" key={hex}><i style={{background:hex}}/><strong>{label}</strong><code>{hex}</code></div>)}</div><p>PKR helps organisers manage privately arranged games. It does not accept wagers, hold funds or execute transfers.</p><p><a href="/pricing">PKR host plans</a> · <a href="/install">Install PKR</a></p></section>
 </main>}
