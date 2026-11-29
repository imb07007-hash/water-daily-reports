/* Network-first offline fallback. Never caches reports, credentials, or app assets. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 if(event.request.mode!=='navigate'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لا يوجد اتصال</title><body style="font:16px Tahoma,sans-serif;background:#f3f7fb;color:#0362af;text-align:center;padding:12vh 20px"><h1>لا يوجد اتصال بالشبكة</h1><p>تظل المسودات المحلية المحفوظة على الجهاز. يلزم الاتصال للتحقق من الحساب والوصول إلى التقارير.</p><a href="/">إعادة المحاولة</a></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});