/* Unified station workspace. All records use the existing authenticated transport and database RLS. */
(function(){
'use strict';
const H=()=>window.WSMaintenanceHost;
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=v=>Number(v).toLocaleString('en-US',{maximumFractionDigits:2});
const value=v=>v===null||v===undefined||String(v).trim()===''?null:(Number.isFinite(Number(v))?Number(v):null);
const day=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const shift=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const stamp=v=>v?new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn',{timeZone:'Asia/Riyadh',dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'—';
const kinds={observation:'الملاحظات والإجراءات',incident:'الأعطال والتوقفات',permit:'متابعة تصاريح العمل',document:'مكتبة المراجع الفنية'};
const statuses={open:'مفتوح',in_progress:'قيد المتابعة',closed:'مغلق'};
const priorities={normal:'عادي',high:'مرتفع',critical:'حرج'};
const manager=()=>['admin','superadmin'].includes(H()?.role?.());
const ready=()=>!!H()?.signedIn?.()&&document.body.dataset.auth==='ready';
const stations=()=>H()?.stations?.()||[];
const permitted=id=>ready()&&stations().some(s=>s.id===id)&&(manager()||H()?.stationId?.()===id);
let selected='',owner='',sequence=0,registerSequence=0,kind='observation',busy=false,scopeObserver=null,registerRows=[],scopeApplying=false;
let details=new Map(),origin=null,activeDetail=null,previewDialog=null;
function reset(){
 selected='';owner='';sequence++;registerSequence++;kind='observation';busy=false;registerRows=[];
 scopeObserver?.disconnect();scopeObserver=null;
 $('wsStationHub')?.remove();$('wsGlobalStation')?.remove();details.clear();origin=null;activeDetail=null;previewDialog?.remove();previewDialog=null;
}
function syncOwner(){
 const uid=H()?.userId?.()||'';
 if(uid!==owner){reset();owner=uid;selected=manager()?'':H()?.stationId?.()||'';}
 if(selected&&!permitted(selected))selected='';
}
function options(){
 return (manager()?'<option value="">جميع المحطات</option>':'')+stations().map(s=>'<option value="'+esc(s.id)+'"'+(s.id===selected?' selected':'')+'>'+esc(s.name)+'</option>').join('');
}
function globalSelector(){
 const header=document.querySelector('.ws-v3-top-actions');
 if(!header||!ready())return;
 let node=$('wsGlobalStation');
 if(!node){
  node=document.createElement('label');node.id='wsGlobalStation';node.className='ws-hub-global';
  node.innerHTML='<span>المحطة النشطة</span><select id="wsGlobalStationSelect" aria-label="المحطة النشطة"></select>';
  header.prepend(node);
 }
 const s=$('wsGlobalStationSelect');s.innerHTML=options();s.value=selected;s.disabled=!manager();
}
function choose(id,apply=true){
 if(!ready())return false;
 syncOwner();
 if(id&&!permitted(id)||!id&&!manager())return false;
 if(apply&&window.WSMaintenance?.isBusy?.()&&window.WSShellUI?.currentRoute?.().startsWith('maintenance/'))return false;
 if(apply&&document.querySelector('[data-maintenance-bulk-overlay]'))return false;
 if(apply&&id&&manager()&&window.WSShellUI?.currentRoute?.()==='reports'&&!window.WSPlatformHost?.selectReportStation?.(id)){alert('أكمل تعديل التقرير الحالي أولًا.');return false;}
 if(selected!==id){details.clear();activeDetail=null;origin=null;previewDialog?.close();}
 selected=id;globalSelector();window.WSShellUI?.refreshBreadcrumb?.();
 const select=$('wsHubStation');if(select)select.value=id;
 if(apply)onRoute(window.WSShellUI?.currentRoute?.()||'home');
 else if(window.WSShellUI?.currentRoute?.()==='home')renderHub();
 return true;
}
function selectField(id,station,allValue=''){
 const field=$(id);if(!field||field.disabled)return false;
 const v=station||allValue;if(![...field.options].some(o=>o.value===v))return false;
 if(field.value!==v){field.value=v;scopeApplying=true;try{field.dispatchEvent(new Event('change',{bubbles:true}));}finally{scopeApplying=false;}}
 return true;
}
function onRoute(route){
 if(!ready())return;
 syncOwner();globalSelector();
 const prior=activeDetail;activeDetail=null;window.WSShellUI?.refreshBreadcrumb?.();
 if(prior?.route==='chemicals/overview'&&selected)window.WSPlatformHost?.filterChemicals?.(selected,'all');
 if(prior?.route==='archive/daily'&&route==='archive/daily'&&$('archiveMetricFilter'))$('archiveMetricFilter').value='';
 scopeObserver?.disconnect();scopeObserver=null;
 if(route==='home'){renderHub();return;}
 if(route==='reports'&&selected&&manager())window.WSPlatformHost?.selectReportStation?.(selected);
 if(route.startsWith('archive/')&&manager()&&selected){
  selectField('archiveStation',selected);
  void window.WSPlatformHost?.searchArchive?.();
 }
 if(route.startsWith('maintenance/')&&selected&&manager())window.WSMaintenance?.selectStation?.(selected);
 if(route.startsWith('chemicals/')&&selected&&manager()){
  const apply=()=>{if(!ready()||!window.WSShellUI?.currentRoute?.().startsWith('chemicals/'))return true;
   if(!selectField('chem-widget-stationFilter',selected,'ALL'))return false;
   if(route==='chemicals/entry')selectField('chem-widget-fStation',selected);
   return true;};
  if(!apply()){
   const field=$('chem-widget-stationFilter');
   if(field){scopeObserver=new MutationObserver(()=>{if(apply()){scopeObserver?.disconnect();scopeObserver=null;}});scopeObserver.observe(field,{childList:true});}
  }
 }
}
async function rows(table,params){
 const resp=await H().authedFetch('/rest/v1/'+table+'?'+new URLSearchParams(params));
 if(!resp.ok)throw Error('تعذر قراءة البيانات ('+resp.status+')');
 const result=await resp.json();if(!Array.isArray(result))throw Error('استجابة غير صحيحة');return result;
}
function card(title,metric,detail='',key=''){
 const body='<small>'+esc(title)+'</small><strong>'+esc(metric)+'</strong><span>'+esc(detail)+'</span>';
 if(!key)return '<article class="ws-hub-kpi">'+body+'</article>';
 return '<article class="ws-hub-kpi ws-hub-interactive"><button type="button" class="ws-hub-kpi-main" data-hub-detail="'+esc(key)+'">'+body+'<span class="ws-hub-detail-link">عرض التفاصيل ←</span></button><button type="button" class="ws-hub-quick-preview" data-hub-preview="'+esc(key)+'" aria-label="معاينة '+esc(title)+'">معاينة</button></article>';
}
function mount(root){
 if(!ready()||!root)return;syncOwner();globalSelector();
 if($('wsStationHub'))return;
 const panel=document.createElement('section');panel.id='wsStationHub';panel.className='ws-hub';
 panel.innerHTML='<header class="ws-hub-head"><div><span class="ws-hub-eyebrow">STATION WORKSPACE / 360°</span><h2>مساحة عمل المحطة</h2><p>اختر محطة مرة واحدة وانتقل بين بياناتها دون إعادة الاختيار.</p></div><label>المحطة<select id="wsHubStation" aria-label="اختر محطة">'+options()+'</select></label></header>'+
 '<div id="wsHubBody" aria-live="polite"></div>';
 const hero=root.querySelector('.ws-v3-hero');if(hero)hero.after(panel);else root.prepend(panel);
 renderHub();
}
function renderHub(){
 const panel=$('wsHubBody');if(!panel||!ready())return;
 const ticket=++sequence;
 details.clear();
 const st=stations().find(s=>s.id===selected);
 if(!st){
  panel.innerHTML='<div class="ws-hub-choose"><strong>اختر محطة لعرض مؤشرات التشغيل والصيانة والتنبيهات والسجل الموحد.</strong><div class="ws-hub-station-grid">'+stations().map(s=>'<button type="button" data-ws-hub-select="'+esc(s.id)+'">'+esc(s.name)+' <span>فتح مساحة المحطة ←</span></button>').join('')+'</div></div>';return;
 }
 const shortcuts=[['reports','التقرير اليومي'],['archive/daily','الأرشيف'],['maintenance/overview','الصيانة'],['maintenance/assets','المعدات'],['chemicals/overview','الكيماويات']].filter(([r])=>window.WSShellUI?.allowed?.(r));
 panel.innerHTML='<div class="ws-hub-active"><strong>'+esc(st.name)+'</strong><span id="wsHubConnection" role="status">جارٍ التحديث</span><button type="button" data-ws-hub-refresh>تحديث</button></div>'+
 '<div class="ws-hub-shortcuts">'+shortcuts.map(([r,t])=>'<button type="button" data-ws-hub-route="'+esc(r)+'">'+esc(t)+' ←</button>').join('')+'</div>'+
 '<div id="wsHubMetrics" class="ws-hub-metrics">'+card('التقارير','—','جارٍ القراءة')+card('الإنتاج','—','آخر 30 يوماً')+card('الصيانة','—','الشهر الحالي')+card('المواد الكيميائية','—','آخر القراءات')+'</div>'+
 '<section class="ws-hub-alerts"><h3>التنبيهات والمؤشرات</h3><div id="wsHubAlerts">جارٍ قراءة البيانات…</div></section>'+
 '<section class="ws-hub-register"><h3>سجل المحطة الموحد</h3><p>ملاحظات، أعطال، متابعة تصاريح، ومراجع فنية مرتبطة بالمحطة.</p><div class="ws-hub-tabs" role="tablist">'+Object.entries(kinds).map(([k,t])=>'<button type="button" role="tab" aria-selected="'+(kind===k)+'" data-ws-hub-kind="'+k+'">'+esc(t)+'</button>').join('')+'</div><div id="wsHubRegister"></div></section>';
 loadMetrics(st.id,ticket);loadRegister();
}
async function loadMetrics(id,ticket){
 const today=day(),from=shift(today,-30),yesterday=shift(today,-1);
 const results=await Promise.allSettled([
  rows('reports',{select:'id,station_id,report_date,data,created_at,source,source_sent_at',station_id:'eq.'+id,report_date:'gte.'+from,order:'report_date.desc',limit:'60'}),
  rows('maintenance_monthly_summary',{select:'work_count,done_count,not_done_count,needs_cm_count',station_id:'eq.'+id,period_month:'eq.'+today.slice(0,7)+'-01',limit:'1'}),
  rows('chemical_inventory',{select:'id,station_id,material,stage,coverage_days,reading_date,quantity,unit',station_id:'eq.'+id,order:'reading_date.desc,updated_at.desc',limit:'500'})
 ]);
 if(ticket!==sequence||selected!==id||!ready()||!$('wsHubMetrics'))return;
 const valid=results.map(x=>x.status==='fulfilled'?x.value:null);
 const [reports,maintenance,chemicals]=valid;
 const alerts=[],notes=[];
 let metricCards=[];
 if(reports){
  const unique=new Map();for(const r of reports)if(r.report_date>=from&&r.report_date<=today&&!unique.has(r.report_date))unique.set(r.report_date,r);
  const days=[...unique.values()].filter(r=>r.report_date<=yesterday);
  const prod=days.map(r=>value(r.data?.metrics?.production)).filter(v=>v!==null);
  const paired=days.map(r=>[value(r.data?.metrics?.production),value(r.data?.metrics?.power)]).filter(([p,e])=>p!==null&&p>0&&e!==null&&e>=0);
  const latest=[...unique.values()].sort((a,b)=>b.report_date.localeCompare(a.report_date))[0];
  const lp=value(latest?.data?.metrics?.production);
  const missing=Array.from({length:30},(_,i)=>shift(from,i)).filter(d=>!unique.has(d));
  details.set('reports',{title:'التزام التقارير',route:'archive/daily',station:id,from,to:yesterday,items:days,missing});
  details.set('production',{title:'الإنتاج المسجل',route:'archive/daily',station:id,from,to:yesterday,metric:'production',items:days.filter(r=>value(r.data?.metrics?.production)!==null)});
  if(latest)details.set('latest',{title:'آخر إنتاج',route:'archive/daily',station:id,from:latest.report_date,to:latest.report_date,items:[latest]});
  metricCards.push(card('التزام التقارير — 30 يومًا',days.length+' / 30','أيام مكتملة حتى أمس','reports'));
  metricCards.push(card('الإنتاج المسجل — 30 يومًا',prod.length?number(prod.reduce((a,b)=>a+b,0))+' م³':'—',prod.length+' يومًا بقياس متوفر','production'));
  metricCards.push(card('آخر إنتاج',lp===null?'—':number(lp)+' م³',latest?'تاريخ '+latest.report_date:'لا توجد تقارير',latest?'latest':''));
  if(!unique.has(yesterday))alerts.push({text:'لا يوجد تقرير مسجل لتاريخ '+yesterday+'.',key:'reports'});
  if(lp===0)alerts.push('آخر قراءة إنتاج مسجلة تساوي صفرًا؛ تحقق من سبب الحالة في التقرير.');
  if(latest)notes.push('آخر تقرير: '+latest.report_date+' — '+stamp(latest.source_sent_at||latest.created_at));
  if(paired.length){const total=paired.reduce((a,x)=>a+x[0],0);notes.push('كثافة الطاقة للفترات ذات قراءات متطابقة: '+number(1000*paired.reduce((a,x)=>a+x[1],0)/total)+' kWh/م³ ('+paired.length+' يومًا).');}
 }else metricCards.push(card('التقارير والإنتاج','تعذر القراءة','أعد التحديث'));
 if(maintenance){
  const m=maintenance[0],total=value(m?.work_count),done=value(m?.done_count);
  const period=today.slice(0,7);
  for(const [key,title,status,count] of [['maintenance','سجلات الصيانة','',total],['done','الصيانة المنفذة','DONE',done],['notdone','الصيانة غير المنفذة','NOT DONE',value(m?.not_done_count)],['needcm','تحتاج صيانة تصحيحية','NEED CM',value(m?.needs_cm_count)]])details.set(key,{title,route:'maintenance/records',station:id,period,status,count});
  metricCards.push(card('إنجاز سجلات الصيانة',total===null||done===null?'—':done+' / '+total,'سجلات الشهر الحالي فقط','maintenance'));
  metricCards.push(card('الصيانة المنفذة',done===null?'—':String(done),'الشهر الحالي','done'));
  if(value(m?.not_done_count)>0)alerts.push({text:'سجلات صيانة بحالة NOT DONE: '+m.not_done_count+'.',key:'notdone'});
  if(value(m?.needs_cm_count)>0)alerts.push({text:'سجلات تحتاج صيانة تصحيحية: '+m.needs_cm_count+'.',key:'needcm'});
 }else metricCards.push(card('الصيانة','تعذر القراءة','أعد التحديث'));
 if(chemicals){
  const seen=new Set(),current=[];for(const r of chemicals){const key=String(r.material).trim().toLowerCase()+'|'+r.stage;if(!seen.has(key)){seen.add(key);current.push(r);}}
  const low=current.filter(r=>value(r.coverage_days)!==null&&value(r.coverage_days)<30);
  details.set('low',{title:'المخزون المنخفض',route:'chemicals/overview',station:id,risk:'critical',items:low});
  metricCards.push(card('مخزون منخفض',String(low.length),current.length+' مادة مرصودة — تغطية أقل من 30 يومًا','low'));
  low.forEach(r=>alerts.push({text:'مخزون '+r.material+': '+number(r.coverage_days)+' يوم تغطية.',key:'low'}));
 }else metricCards.push(card('الكيماويات','تعذر القراءة','أعد التحديث'));
 $('wsHubMetrics').innerHTML=metricCards.join('');
 $('wsHubAlerts').innerHTML=(alerts.length?'<ul>'+alerts.map(a=>'<li>'+(typeof a==='string'?esc(a):'<button type="button" class="ws-hub-alert-link" data-hub-detail="'+esc(a.key)+'">'+esc(a.text)+' ←</button>')+'</li>').join('')+'</ul>':'<p>'+esc(valid.some(x=>x===null)?'البيانات غير مكتملة، لا يمكن تأكيد خلو المحطة من التنبيهات.':'لا توجد تنبيهات وفق القراءات المتاحة.')+'</p>')+notes.map(n=>'<p class="ws-hub-note">'+esc(n)+'</p>').join('')+'<p class="ws-hub-note">تنبيهات مبنية على البيانات المسجلة؛ ليست إنذارًا لحظيًا أو بديلًا عن نظام السلامة.</p>';
 $('wsHubConnection').textContent=valid.every(x=>x!==null)?'تم التحديث '+stamp(new Date()):'تحديث جزئي — تحقق من الاتصال';
}
function detailUrl(d){const q=new URLSearchParams({station:d.station});for(const k of ['from','to','period','status','risk','metric'])if(d[k])q.set(k,d[k]);return location.pathname+location.search+'#ws/'+d.route+'?'+q;}
function applyDetail(d){
 if(!d||!permitted(d.station)||!window.WSShellUI?.allowed?.(d.route))return false;
 if(!choose(d.station,false))return false;
 activeDetail=d;
 if(d.route==='maintenance/records')return window.WSMaintenance?.filterRecords?.(d.station,d.period,d.status||'')===true;
 if(d.route==='chemicals/overview')return window.WSPlatformHost?.filterChemicals?.(d.station,d.risk||'all')===true;
 if(d.route==='archive/daily'){
  selectField('archiveStation',d.station);
  if($('archiveFrom'))$('archiveFrom').value=d.from;
  if($('archiveTo'))$('archiveTo').value=d.to;
  if($('archiveMetricFilter'))$('archiveMetricFilter').value=d.metric||'';
  void window.WSPlatformHost?.searchArchive?.();return true;
 }
 return false;
}
function openDetail(d){
 if(!d||!permitted(d.station)||!window.WSShellUI?.allowed?.(d.route))return false;
 const pos=document.scrollingElement?.scrollTop||0;
 if(!window.WSShellUI.navigate(d.route,{skipContext:true,history:'none'}))return false;
 origin={station:d.station,pos};if(!applyDetail(d))return false;
 history.pushState({wsRoute:d.route},'',detailUrl(d));window.WSShellUI?.refreshBreadcrumb?.();return true;
}
function returnHub(){
 const saved=origin,station=selected;
 if(!window.WSShellUI?.navigate('home'))return false;
 activeDetail=null;origin=null;
 if(station&&selected!==station)choose(station,false);
 if(saved&&saved.station===station)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(document.scrollingElement)document.scrollingElement.scrollTop=saved.pos;}));
 return true;
}
function restoreDetail(route){
 const hash=location.hash,idx=hash.indexOf('?');if(idx<0||!hash.startsWith('#ws/'+route+'?')){activeDetail=null;return false;}
 const p=new URLSearchParams(hash.slice(idx+1)),station=p.get('station');
 if(!permitted(station))return false;
 const d={route,station},dateOk=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'');
 if(route==='archive/daily'&&dateOk(p.get('from'))&&dateOk(p.get('to'))&&p.get('from')<=p.get('to')){d.from=p.get('from');d.to=p.get('to');d.metric=['production','raw','export','power'].includes(p.get('metric'))?p.get('metric'):'';d.title=d.metric==='production'?'الإنتاج المسجل':'تقارير الفترة';}
 else if(route==='maintenance/records'&&/^\d{4}-\d{2}$/.test(p.get('period')||'')&&['','DONE','NOT DONE','NEED CM','OTHER_THAN_DONE'].includes(p.get('status')||'')){d.period=p.get('period');d.status=p.get('status')||'';d.title='سجلات الصيانة المحددة';}
 else if(route==='chemicals/overview'&&p.get('risk')==='critical'){d.risk='critical';d.title='المخزون المنخفض';}
 else return false;
 const ok=applyDetail(d);window.WSShellUI?.refreshBreadcrumb?.();return ok;
}
async function showPreview(d,trigger){
 if(!d||!permitted(d.station))return;
 previewDialog?.remove();
 const dialog=document.createElement('dialog');previewDialog=dialog;dialog.className='ws-hub-preview';
 const title=stations().find(s=>s.id===d.station)?.name||d.station;
 dialog.innerHTML='<header><div><h2>'+esc(d.title)+'</h2><small>'+esc(title)+' · '+esc(d.period||[d.from,d.to].filter(Boolean).join(' — ')||'أقل من 30 يومًا')+'</small></div><button type="button" data-preview-close aria-label="إغلاق المعاينة">✕</button></header><div class="ws-hub-preview-body" aria-live="polite">جارٍ تحميل التفاصيل…</div><footer><button type="button" data-preview-open>فتح الصفحة الكاملة ←</button><a href="'+esc(detailUrl(d))+'" target="_blank" rel="noopener noreferrer">فتح في تبويب مستقل ↗</a></footer>';
 document.body.append(dialog);dialog.addEventListener('close',()=>{dialog.remove();if(previewDialog===dialog)previewDialog=null;trigger?.focus();},{once:true});
 dialog.querySelector('[data-preview-close]').onclick=()=>dialog.close();
 dialog.querySelector('[data-preview-open]').onclick=()=>{dialog.close();openDetail(d);};
 dialog.showModal();
 let items=d.items;
 try{
 if(d.route==='maintenance/records'){
  const q={select:'id,original_equipment,original_area,status,work_date,maintenance_assets(asset_name,area)',station_id:'eq.'+d.station,period_month:'eq.'+d.period+'-01',order:'work_date.desc.nullslast,id.asc',limit:'40'};
  if(d.status)q.status=d.status==='DONE'?'in.("DONE","DONE WITH COMMENT")':d.status==='OTHER_THAN_DONE'?'not.in.("DONE","DONE WITH COMMENT")':'eq.'+d.status;items=await rows('maintenance_records',q);
 }
 if(!dialog.isConnected||!permitted(d.station))return;
 const body=dialog.querySelector('.ws-hub-preview-body');
 const display=(items||[]).map(r=>{
  if(d.route==='chemicals/overview')return [r.material,number(r.coverage_days)+' يوم',r.reading_date];
  if(d.route==='maintenance/records')return [r.original_equipment||r.maintenance_assets?.asset_name||'—',r.status||'—',r.work_date||'—'];
  const p=value(r.data?.metrics?.production);return [r.report_date,p===null?'غير مسجل':number(p)+' م³','تقرير محفوظ'];
 });
 body.innerHTML=(display.length?'<table><thead><tr><th>السجل</th><th>القراءة / الحالة</th><th>التاريخ / النوع</th></tr></thead><tbody>'+display.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>لا توجد سجلات مطابقة.</p>')+(d.missing?.length?'<h3>أيام دون تقرير</h3><p>'+d.missing.map(esc).join('، ')+'</p>':'')+(d.route==='maintenance/records'&&items.length===40?'<p>أول 40 سجلًا؛ افتح الصفحة الكاملة للبقية.</p>':'');
 }catch(e){if(dialog.isConnected)dialog.querySelector('.ws-hub-preview-body').textContent=e.message;}
}
function formMarkup(){
 const eventFields=kind==='incident'?'<label>بداية التوقف (بتوقيت جهازك)<input name="event_start" type="datetime-local" required></label><label>نهاية التوقف إن انتهى<input name="event_end" type="datetime-local"></label>':'';
 return '<details class="ws-hub-add"><summary>＋ تسجيل '+esc(kinds[kind])+'</summary><form id="wsHubForm"><label>العنوان<input name="title" required minlength="3" maxlength="180"></label><label>المسؤول<input name="responsible" maxlength="180"></label><label>الأولوية<select name="priority"><option value="normal">عادي</option><option value="high">مرتفع</option><option value="critical">حرج</option></select></label><label>تاريخ المتابعة<input name="due_date" type="date"></label>'+eventFields+
 '<label class="ws-hub-wide">التفاصيل<textarea name="description" maxlength="6000" rows="3"></textarea></label><label class="ws-hub-wide">رابط HTTPS للمرجع أو الصورة<input name="reference_url" type="url" maxlength="1500" '+(kind==='document'?'required':'')+'></label>'+
 (kind==='permit'?'<p class="ws-hub-wide ws-hub-note">هذا سجل متابعة فقط، ولا يصدر أو يعتمد تصريحًا ميدانيًا أو إذن تشغيل.</p>':'')+
 '<button type="submit" class="ws-hub-primary">حفظ السجل</button><span id="wsHubFormStatus" role="status"></span></form></details>';
}
function safeLink(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
async function loadRegister(){
 const root=$('wsHubRegister'),id=selected,k=kind,ticket=++registerSequence;
 if(!root||!permitted(id))return;
 root.innerHTML=formMarkup()+'<div id="wsHubRegisterList" aria-live="polite">جارٍ تحميل السجل…</div>';
 try{
  const items=await rows('station_followups',{select:'id,station_id,kind,title,description,priority,status,responsible,due_date,event_start,event_end,reference_url,resolution,created_at,updated_at',station_id:'eq.'+id,kind:'eq.'+k,order:'created_at.desc',limit:'150'});
  if(ticket!==registerSequence||selected!==id||kind!==k||!ready())return;
  registerRows=items.filter(x=>x.station_id===id&&x.kind===k);
  const open=registerRows.filter(x=>x.status!=='closed'),late=open.filter(x=>x.due_date&&x.due_date<day());
  const durations=registerRows.filter(x=>x.event_start&&x.event_end).map(x=>(Date.parse(x.event_end)-Date.parse(x.event_start))/3600000).filter(x=>Number.isFinite(x)&&x>=0);
  const list=$('wsHubRegisterList');
  list.innerHTML='<div class="ws-hub-register-stats"><span>مفتوح: '+open.length+'</span><span>متجاوز تاريخ المتابعة: '+late.length+'</span>'+(k==='incident'&&durations.length?'<span>متوسط زمن التوقف المكتمل: '+number(durations.reduce((a,b)=>a+b,0)/durations.length)+' ساعة</span>':'')+'</div>'+
   (registerRows.length?registerRows.map(r=>{
    const link=safeLink(r.reference_url);
    return '<article class="ws-hub-record"><div><strong>'+esc(r.title)+'</strong><small>'+esc(statuses[r.status]||r.status)+' · '+esc(priorities[r.priority]||r.priority)+' · '+esc(stamp(r.created_at))+'</small></div>'+
    '<p>'+esc(r.description||'—')+'</p><small>المسؤول: '+esc(r.responsible||'—')+' | المتابعة: '+esc(r.due_date||'—')+'</small>'+
    (r.event_start?'<small>البداية: '+esc(stamp(r.event_start))+' | النهاية: '+esc(stamp(r.event_end))+'</small>':'')+
    (link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">فتح المرجع ↗</a>':'')+
    (r.resolution?'<p>الإجراء: '+esc(r.resolution)+'</p>':'')+
    (manager()&&r.status!=='closed'?'<div class="ws-hub-actions">'+(r.status==='open'?'<button type="button" data-ws-hub-record="'+esc(r.id)+'" data-ws-hub-status="in_progress">بدء المتابعة</button>':'')+'<button type="button" data-ws-hub-record="'+esc(r.id)+'" data-ws-hub-status="closed">إغلاق بالإجراء</button></div>':'')+'</article>';
   }).join(''):'<p class="ws-hub-note">لا توجد سجلات في هذا القسم حتى الآن.</p>')+'<p class="ws-hub-note">يعرض أحدث 150 سجلًا في القسم.</p>';
 }catch(e){if(ticket===registerSequence&&$('wsHubRegisterList'))$('wsHubRegisterList').textContent=e.message;}
}
async function saveForm(form){
 if(busy||!permitted(selected)||!form.reportValidity())return;
 const id=selected,k=kind,fd=new FormData(form),get=n=>String(fd.get(n)||'').trim();
 const url=get('reference_url');if(url&&!safeLink(url)){ $('wsHubFormStatus').textContent='أدخل رابط HTTPS صالحًا.';return; }
 const payload={station_id:id,kind:k,title:get('title'),description:get('description'),responsible:get('responsible'),priority:get('priority'),due_date:get('due_date')||null,reference_url:url||null};
 if(k==='incident'){for(const n of ['event_start','event_end'])payload[n]=get(n)?new Date(get(n)).toISOString():null;if(payload.event_end&&payload.event_end<payload.event_start){$('wsHubFormStatus').textContent='نهاية التوقف يجب ألا تسبق البداية.';return;}}
 const button=form.querySelector('button[type="submit"]');busy=true;button.disabled=true;
 try{const r=await H().authedFetch('/rest/v1/station_followups',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(payload)});if(!r.ok)throw Error('لم يُحفظ السجل ('+r.status+').');if(selected===id&&kind===k&&ready())await loadRegister();}
 catch(e){if(form.isConnected)$('wsHubFormStatus').textContent=e.message;}
 finally{busy=false;if(button.isConnected)button.disabled=false;}
}
async function changeStatus(button){
 const id=button.dataset.wsHubRecord,status=button.dataset.wsHubStatus,r=registerRows.find(x=>x.id===id);
 if(!r||!manager()||!permitted(r.station_id)||busy||!['in_progress','closed'].includes(status))return;
 const payload={status};
 if(status==='closed'){const resolution=prompt('سجّل الإجراء المتخذ قبل الإغلاق');if(!resolution||resolution.trim().length<3)return;payload.resolution=resolution.trim();
  if(r.kind==='incident'&&r.event_start&&!r.event_end){const ending=prompt('إن انتهى التوقف، أدخل تاريخ ووقت انتهائه بصيغة ISO مع المنطقة الزمنية، أو اتركه فارغًا إذا لم يُوثق.');if(ending){const dt=new Date(ending);if(!Number.isFinite(dt.getTime())||dt.getTime()<Date.parse(r.event_start)){alert('وقت نهاية غير صالح.');return;}payload.event_end=dt.toISOString();}}}
 busy=true;button.disabled=true;
 try{const response=await H().authedFetch('/rest/v1/station_followups?id=eq.'+encodeURIComponent(id)+'&station_id=eq.'+encodeURIComponent(r.station_id)+'&status=eq.'+encodeURIComponent(r.status),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});if(!response.ok)throw Error('تعذر حفظ الإجراء ('+response.status+').');const changed=await response.json();if(!Array.isArray(changed)||changed.length!==1)throw Error('تغيّر السجل أو الصلاحية؛ حدّث الصفحة.');if(ready()&&selected===r.station_id)await loadRegister();}
 catch(e){if(ready())alert(e.message);}
 finally{busy=false;if(button.isConnected)button.disabled=false;}
}
function install(){
 document.addEventListener('change',e=>{
  if(!ready()||scopeApplying)return;
  if(['wsHubStation','wsGlobalStationSelect'].includes(e.target.id)){if(!choose(e.target.value))e.target.value=selected;return;}
  if(manager()&&['stationSelect','archiveStation','mw-station','chem-widget-stationFilter'].includes(e.target.id)&&permitted(e.target.value))choose(e.target.value,false);
 });
 document.addEventListener('click',e=>{
  const detail=e.target.closest('button[data-hub-detail],button[data-hub-preview]');
  if(detail&&ready()){e.preventDefault();e.stopPropagation();const d=details.get(detail.dataset.hubDetail||detail.dataset.hubPreview);if(detail.dataset.hubPreview)void showPreview(d,detail);else openDetail(d);return;}
  const b=e.target.closest('button[data-ws-station-hub],button[data-ws-hub-select],button[data-ws-hub-route],button[data-ws-hub-refresh],button[data-ws-hub-kind],button[data-ws-hub-record]');
  if(!b||!ready())return;
  e.preventDefault();e.stopPropagation();
  if(b.hasAttribute('data-ws-station-hub')||b.hasAttribute('data-ws-hub-select')){choose(b.dataset.wsStationHub||b.dataset.wsHubSelect);$('wsStationHub')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
  if(b.dataset.wsHubRoute){window.WSShellUI?.navigate(b.dataset.wsHubRoute);return;}
  if(b.hasAttribute('data-ws-hub-refresh')){renderHub();return;}
  if(b.dataset.wsHubKind&&Object.hasOwn(kinds,b.dataset.wsHubKind)){kind=b.dataset.wsHubKind;document.querySelectorAll('[data-ws-hub-kind]').forEach(x=>x.setAttribute('aria-selected',String(x.dataset.wsHubKind===kind)));loadRegister();return;}
  if(b.dataset.wsHubRecord)void changeStatus(b);
 },true);
 document.addEventListener('submit',e=>{if(e.target.id==='wsHubForm'){e.preventDefault();void saveForm(e.target);}});
 window.addEventListener('offline',()=>{if($('wsHubConnection'))$('wsHubConnection').textContent='غير متصل — المسودات المحلية فقط';});
 window.addEventListener('online',()=>{if($('wsHubConnection'))$('wsHubConnection').textContent='عاد الاتصال — حدّث البيانات';});
}
window.WSWorkspace=Object.freeze({mount,choose,onRoute,reset,station:()=>selected,returnHub,restoreDetail,activeDetail:()=>activeDetail,openDetail});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
