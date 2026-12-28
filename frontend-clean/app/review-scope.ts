// Only the protected branded staging build sets this public marker.
// The ordinary Next workspace and the production application never set it.
export const sameOriginReview=process.env.NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW==='1';
export const reviewPath='/pkr-review/index.html';
export const referenceAsset=(name:string)=>(sameOriginReview?'/pkr-review/':'/')+name;

// Preserve explicit access to legacy account/room/installation controls.
export const originalDashboard=sameOriginReview?'/dashboard?workspace=legacy':'/dashboard';
