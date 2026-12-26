/** Approved Clubhouse prototype: exact symbol geometry and typography. */
export default function ClubhouseBrand({className='',decorative=false}:{className?:string;decorative?:boolean}){
 return <span className={'pkr-ch-brand '+className} role={decorative?undefined:'img'} aria-label={decorative?undefined:'PKR'} aria-hidden={decorative||undefined}>
 <svg className="pkr-ch-brand-symbol" viewBox="0 0 44 46" aria-hidden="true"><path d="M22 1.5 42.5 23 22 44.5 1.5 23Z" fill="currentColor"/><path d="M22 9.5c-3.1 6.3-11 10.4-11 16.2a6.9 6.9 0 0 0 10 6.1c-.5 3-1.6 4.6-4 6.8h10c-2.4-2.2-3.5-3.8-4-6.8a6.9 6.9 0 0 0 10-6.1c0-5.8-7.9-9.9-11-16.2Z" fill="var(--ch-accent-ink,#142c23)"/><path d="M21.7 17.2h.6v11.5h-.6z" fill="currentColor"/></svg><span className="pkr-ch-brand-word">PKR</span></span>;
}
