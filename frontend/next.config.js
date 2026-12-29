// Fail closed for hosted builds; local/synthetic development stays isolated.
require('./scripts/release-proof.cjs').validateTarget(process.env);

/** @type {import('next').NextConfig} */
module.exports = {
  // Exclude the Next.js development badge from real PKR UI preview screenshots.
  devIndicators: false,
  async headers() {
    const privateRoutes=[
      '/dashboard/:path*','/events/:path*','/games/:path*',
      '/insights/:path*','/schedule/:path*',
      '/invite/:path*','/phone-invite/:path*','/mobile-login/:path*','/invitations/:path*','/invited-games/:path*','/payments/:path*','/results/:path*','/pkr-app/:path*'
    ];
    const privateHeaders=privateRoutes.map(source=>({
      source,
      headers:[{key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'}]
    }));
    const stageHeaders=process.env.PKR_CLOUDFLARE_BUILD==='1'&&process.env.PKR_PRODUCTION_CANDIDATE!=='1'?[{source:'/:path*',headers:[{key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'}]}]:[];
    return [...stageHeaders,...privateHeaders,...['/release-proof.json','/app-version.json','/sw.js','/manifest.json','/icon-192.png','/icon-512.png','/apple-touch-icon.png'].map(source=>({
      source,headers:[{key:'Cache-Control',value:'no-store, max-age=0'}]
    }))];
  },
  images: {
    remotePatterns: [{ protocol:'https', hostname:'lh3.googleusercontent.com' }],
  },
};
