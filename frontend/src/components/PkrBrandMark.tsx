/** One in-app identity, derived directly from the complete approved PKR wordmark.
 * The badge retains P, K and R; the retired isolated P is not an in-app logo.
 * Decorative instances are hidden from screen readers. */
export default function PkrBrandMark({className='',decorative=true}:{
 className?:string;decorative?:boolean;
}){
 return <img src="/brand/pkr-powerplay-wordmark-badge.svg"
   className={'pkr-brand-mark '+className}
   alt={decorative?'':'PKR Power Play'}
   aria-hidden={decorative?true:undefined}
   width={120} height={48} loading="eager" decoding="async"/>;
}
