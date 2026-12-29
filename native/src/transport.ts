// Native API transport: never infer that an unconfirmed write was saved.
export function requestFailure(status:number,error:unknown,method='GET'):string{
 const safe=typeof error==='string'&&error.trim().length>0&&error.length<=400?error:null;
 if(status===429)return 'PKR is temporarily rate limited (429). '+(method==='GET'?'Please refresh shortly.':'The update was not confirmed. Refresh its current status before trying again.');
 if(status>=500)return 'PKR service is temporarily unavailable ('+status+'). '+(method==='GET'?'Your saved records have not been checked. Refresh shortly.':'The update was not confirmed. Refresh its current status before trying again.');
 return safe||'PKR request failed ('+status+'). '+(method==='GET'?'Refresh and try again.':'Check the saved status before retrying.');
}
export function refreshRequiresSignIn(status:number,error:unknown):boolean{
 return (status===401&&(error==='Unauthorized'||error==='Invalid or expired token'))||
        (status===404&&error==='User not found');
}
export function isAuthenticationRejection(status:number,error:unknown):boolean{
 return status===401&&(error==='Unauthorized'||error==='Invalid or expired token');
}
export async function responseError(response:Response):Promise<unknown>{
 try{const value=await response.json();return value&&typeof value==='object'&&!Array.isArray(value)?value.error:undefined;}
 catch{return undefined;}
}
export async function fetchWithDeadline(input:string,init:RequestInit={},timeoutMs=25000):Promise<Response>{
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),timeoutMs);
 try{return await fetch(input,{...init,signal:controller.signal});}
 catch{
  const method=(init.method||'GET').toUpperCase();
  throw new Error(controller.signal.aborted
   ?'PKR did not respond in time. '+(method==='GET'?'Please refresh.':'The update was not confirmed. Refresh its current status before retrying.')
   :'PKR could not reach the service. Check your connection. '+(method==='GET'?'Please refresh.':'The update was not confirmed. Refresh its current status before retrying.'));
 }finally{clearTimeout(timeout);}
}
