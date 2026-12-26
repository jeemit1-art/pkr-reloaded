import ClubhouseBrand from '@/components/ClubhouseBrand';
/** Shared in-app identity; public and OAuth assets remain separate. */
export default function PkrBrandMark({className='',decorative=true}:{className?:string;decorative?:boolean}){
 return <ClubhouseBrand className={'pkr-brand-mark '+className} decorative={decorative}/>;
}
