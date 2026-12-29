// Both Next.js and Workers use standard Web APIs to serve approved build-time PNGs.
// No runtime filesystem, image-generation dependency, network or user input.
import images from './brand-route-images.generated.json';

export function brandImageResponse(key: keyof typeof images): Response {
  const item=images[key];
  const binary=atob(item.base64);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return new Response(bytes,{
    headers:{
      'Content-Type':'image/png',
      'Cache-Control':'public, max-age=3600, must-revalidate',
      'X-Content-Type-Options':'nosniff',
    },
  });
}
