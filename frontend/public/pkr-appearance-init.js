/* Apply official PKR colour mode before hydration. Live gameplay keeps its own table CSS. */
(()=>{try{
 const p=location.pathname;
 if(!/^\/(instant|dashboard|events|games|results|payments|account|insights|schedule|install|invite|phone-invite|mobile-login)(\/|$)/.test(p)
   ||/^\/games\/[^/]+\/(play|tv)(\/|$)/.test(p)||/^\/games\/live(\/|$)/.test(p))return;
 const saved=localStorage.getItem('pkr_personal_appearance_v1');
 const selected=saved==='light'||saved==='dark'||saved==='system'?saved:'dark';
 const resolved=selected==='system'
  ?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):selected;
 const root=document.documentElement;
 root.setAttribute('data-pkr-personal-theme',resolved);
 root.setAttribute('data-pkr-personal-style','private-club');
 root.style.colorScheme=resolved;
 const meta=document.querySelector('meta[name="theme-color"]');
 if(meta)meta.setAttribute('content',resolved==='light'?'#F5F5EF':'#0B0D14');
}catch{/* React provider restores display preferences if storage is unavailable. */}})();
