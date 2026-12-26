import type {MetadataRoute} from 'next';

export default function robots():MetadataRoute.Robots {
 if(process.env.NEXT_PUBLIC_PKR_ENV==='staging')return {rules:[{userAgent:'*',disallow:'/'}]};
 return {
  rules:[{
   userAgent:'*',
   allow:'/',
   disallow:['/dashboard','/events/','/games/','/insights','/schedule','/invite/','/phone-invite/','/mobile-login']
  }],
  sitemap:'https://mypkr.app/sitemap.xml',
  host:'https://mypkr.app'
 };
}
