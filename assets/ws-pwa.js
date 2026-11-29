/* Installable shell; no application data is cached by the worker. */
if(location.protocol==='https:'&&'serviceWorker' in navigator){
 window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(err=>console.warn('Offline shell unavailable',err)),{once:true});
}
