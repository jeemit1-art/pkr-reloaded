import type {MetadataRoute} from 'next';

export default function robots():MetadataRoute.Robots {
 if(process.env.NEXT_PUBLIC_PKR_ENV==='staging')return {rules:[{userAgent:'*',disallow:'/'}]};
 return {
  rules:[{
   userAgent:'*',
   allow:'/',
   disallow:['/dashboard','/events/','/games/','/insights','/schedule','/invite/','/phone-invite/','/mobile-login','/invitations/','/invited-games/','/payments','/results','/pkr-app/']
  }],
  sitemap:'https://mypkr.app/sitemap.xml',
  host:'https://mypkr.app'
 };
}
