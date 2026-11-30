import ExcelJS from "npm:exceljs@4.4.0";
import {createHash} from "node:crypto";
import {Buffer} from "node:buffer";
const DB_URL=Deno.env.get("SUPABASE_URL")||"";
const SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const ORIGIN="https://water-daily-reports.onrender.com";
const XLSX_MIME="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BUCKET="plant-source-excel";
const BOOTSTRAP_IMPORTED_SOURCE_SHA="527d8e6a2f8a";

// Immutable read-only Excel parsing. No Google Drive write method exists here.
const SOURCE_ID='1bs0dVSr-YVtX87iZlYn1M_fXCN87b938', REPORT_SHEET='تقرير الإنتاج';
const STATIONS={
 'وحده تنقيه المياه السطحيه في سد جيزان':'jizan',
 'وحده تنقيه المياه الجوفيه والسطحيه في ضمد':'damad',
 'منظومه تحليه المياه الجوفيه والسطحيه في سد بيش 1&2':'bish',
 'وحده تنقيه المياه الجوفيه والسطحيه في مربه':'marbah',
 'وحده تحليه المياه الجوفيه في الماطري':'matari',
 'وحده تحليه المياه الجوفيه في محايل':'muhayil'
};
const HEADERS={C:'اسم المحطة',F:'المياه الخام',G:'الإنتاج الفعلي',H:'الإنتاج الاحتياطي',I:'Pypass',J:'الرجيع',K:'كفاءة RO',L:'الكميات المستلمة من',M:'مجموع كميات الضخ',N:'TDS',O:'نسبة الخزن',P:'نسبة الخزن',R:'ملاحظات'};
const ARABIC={'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9'};
function digits(s){return String(s).replace(/[٠-٩۰-۹]/g,c=>ARABIC[c]);}
function norm(s){return digits(s).trim().replace(/[\u064b-\u065fـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/\s+/g,' ').toLowerCase();}
function value(c){if(c===undefined||c===null)return null;if(typeof c==='object'){if('value' in c)return value(c.value);if(Object.hasOwn(c,'result'))return value(c.result);if(Object.hasOwn(c,'text'))return c.text;if(Array.isArray(c.richText))return c.richText.map(x=>x.text||'').join('');return null;}return c;}
function num(c){const v=value(c);if(typeof v==='number')return Number.isFinite(v)?v:null;if(typeof v!=='string')return null;const s=digits(v).trim().replace(/\u00a0/g,'').replace(/[٬,\s]/g,'').replace(/٫/g,'.');if(!s||!/^[-+]?\d+(\.\d+)?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)?n:null;}
function pct(c){const v=value(c);if(v===null)return null;const t=digits(v).trim();const n=typeof v==='number'?v:num(t.replace(/[%٪]/g,''));if(n===null||n<0)return null;const result=t.includes('%')||t.includes('٪')?n:n<=1?n*100:n;return result<=100?String(Number(result.toFixed(4))):null;}
function validateDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Invalid date');const d=new Date(s+'T00:00:00Z');if(isNaN(d)||d.toISOString().slice(0,10)!==s)throw Error('Invalid date');return d;}
function plusDays(s,n){const d=validateDate(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function localDate(now=new Date()){const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const d=Object.fromEntries(p.map(x=>[x.type,x.value]));return `${d.year}-${d.month}-${d.day}`;}
function headerDate(c){const s=digits(value(c)||''),m=s.match(/(20\d{2})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{1,2})/);if(!m)throw Error('Date missing in Q2');const d=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;validateDate(d);return d;}
function txt(c){const v=value(c);return v===null?'':String(v).trim();}
function parse(sheet,now=new Date()){
 for(const [col,title]of Object.entries(HEADERS)){const actual=norm(txt(sheet.getCell(col+'3')));if(!actual.includes(norm(title)))throw Error(`Source layout changed: ${col}3 expected ${title}`);}
 // Daily reports always represent yesterday in Saudi Arabia.
 // The spreadsheet's visual header date is deliberately ignored.
 const productionDate=plusDays(localDate(now),-1);
 const found=new Map();
 for(let r=4;r<=Math.min(sheet.rowCount,350);r++){
  const id=STATIONS[norm(txt(sheet.getCell('C'+r)))];if(!id)continue;
  if(found.has(id))throw Error('Duplicate station '+id);
  const get=col=>sheet.getCell(col+r),production=num(get('G'));
  if(production===null||production<0)throw Error('Invalid production for '+id);
  const metrics={production:String(production)},groups={},notes={},excel={};
  const raw=num(get('F')),tds=num(get('N')),pumping=num(get('M'));
  if(raw!==null&&raw>=0&&['jizan','bish','marbah','matari'].includes(id))metrics.raw=String(raw);
  if(tds!==null&&tds>=0){
   if(['jizan','damad','bish','marbah'].includes(id))metrics.tds=String(tds);
   if(id==='matari')metrics.tds_product=String(tds);
  }
  if(pumping!==null&&pumping>=0&&['marbah','matari'].includes(id))metrics.pumping=String(pumping);
  const received=num(get('L'));
  if(id==='matari'&&received!==null&&received>=0)metrics.nwc=String(received);
  const structured=[
   ['D','design_capacity'],['E','operating_capacity'],
   ['H','reserve_production'],['I','bypass'],['J','reject'],
   ['L','received'],['M','total_pumping']
  ];
  for(const [col,key] of structured){
   const n=num(get(col));
   if(n!==null&&n>=0)excel[key]=String(n);
  }
  for(const [col,key]of [['K','ro_efficiency'],['O','internal_tank_pct'],['P','external_tank_pct']]){
   const n=pct(get(col));
   if(n!==null)excel[key]=n;
  }
  const ro=txt(get('Q'));if(ro)excel.ro_applicable=ro;
  // For ONE physical tank we can safely assign the source reading to that tank.
  // A station with multiple tanks has only an overall percentage in column O;
  // preserve that separately above, never fabricate per-tank values.
  if(excel.internal_tank_pct!==undefined&&['jizan','damad'].includes(id)){
   groups.tanks={tank:{pct:excel.internal_tank_pct}};
  }
  // Column R is prose. Numeric source readings are NOT operational notes.
  const note=txt(get('R'));if(note)notes.notes=note;
  found.set(id,{stationId:id,excelRow:r,data:{metrics,groups,notes,excel}});
 }
 if(found.size!==6)throw Error('Expected six stations; found '+found.size);
 return {productionDate,rows:[...found.values()]};
}
function fingerprint(b){return createHash('sha256').update(b).digest('hex');}
// Duplicate protection compares the source FILE revision, never the numeric measurements.
// A tank percentage, production or TDS may legitimately be identical on consecutive days.
function sourceRevisionAlreadyImported(fileSha256,records=[]){
 const tag='sha256='+fileSha256.slice(0,16);
 return records.some(r=>typeof r.imported_from==='string'&&r.imported_from.includes(tag));
}


const bearer=(key)=>({apikey:key,Authorization:"Bearer "+key});
async function request(path,opts={}){
 const headers={...bearer(SERVICE),...(opts.headers||{})};
 if(opts.body!==undefined&&!(opts.body instanceof Uint8Array))headers["Content-Type"]="application/json";
 const res=await fetch(DB_URL+path,{...opts,headers,signal:AbortSignal.timeout(40000)});
 const raw=await res.text(),body=raw?JSON.parse(raw):[];
 if(!res.ok)throw Error("Database or storage error "+res.status+": "+raw.slice(0,180));
 return body;
}
const api=(path,opts={})=>request("/rest/v1/"+path,opts);
const sourceUrls=[
 "https://drive.usercontent.google.com/download?id="+SOURCE_ID+"&export=download&confirm=t",
 "https://drive.google.com/uc?export=download&id="+SOURCE_ID+"&confirm=t"
];
async function workbookBytes(){
 let last="Source download unavailable";
 for(const url of sourceUrls){
  try{
   const r=await fetch(url,{method:"GET",redirect:"follow",headers:{Accept:XLSX_MIME},signal:AbortSignal.timeout(45000)});
   if(!r.ok){last="Google source HTTP "+r.status;continue}
   const len=Number(r.headers.get("content-length")||0);
   if(len>8000000)throw Error("Source workbook exceeds 8 MB");
   const b=Buffer.from(await r.arrayBuffer());
   if(b.length>=1000&&b.length<=8000000&&b.subarray(0,4).toString("hex")==="504b0304")return b;
   last="Google returned a non-Excel response";
  }catch(e){last=String(e?.message||e)}
 }
 throw Error(last);
}
async function syncProduction(sheet,fileHash,startedAt){
 if(fileHash.startsWith(BOOTSTRAP_IMPORTED_SOURCE_SHA))return {inserted:0,reason:"protected_bootstrap_revision"};
 const parsed=parse(sheet,startedAt);
 const six=parsed.rows.map(r=>r.stationId);
 const prev=await api("reports?select=report_date,imported_from&imported_from=like.*"+fileHash.slice(0,16)+"*&limit=10");
 if(sourceRevisionAlreadyImported(fileHash,prev.filter(r=>r.report_date!==parsed.productionDate)))return {inserted:0,reason:"source_revision_already_imported"};
 const conf=await api("stations?select=id,active,config&id=in.("+six.join(",")+")");
 if(conf.length!==6||conf.some(x=>!x.active))throw Error("An expected station is inactive or missing");
 const configurations=new Map(conf.map(x=>[x.id,x.config]));
 for(const r of parsed.rows){
  const c=configurations.get(r.stationId),allowed=new Set((c?.metrics||[]).map(x=>x.id));
  if(!c||c.id!==r.stationId)throw Error("Station configuration differs: "+r.stationId);
  for(const k of Object.keys(r.data.metrics))if(!allowed.has(k))throw Error("Unconfigured metric "+k+" at "+r.stationId);
  if(r.data.groups.tanks){
   const g=(c.groups||[]).find(x=>x.id==="tanks");
   if(!g||g.items?.length!==1||g.items[0]?.id!=="tank")throw Error("Tank mapping differs: "+r.stationId);
  }
 }
 const existing=await api("reports?select=station_id,report_date&report_date=eq."+parsed.productionDate+"&station_id=in.("+six.join(",")+")&limit=100");
 const keys=new Set(existing.map(x=>x.station_id+":"+x.report_date));
 const incoming=parsed.rows.filter(x=>!keys.has(x.stationId+":"+parsed.productionDate)).map(r=>({
  station_id:r.stationId,report_date:parsed.productionDate,
  data:r.data,config_snapshot:configurations.get(r.stationId),source:"migration",
  imported_from:"google_drive_xlsx:"+SOURCE_ID+":"+REPORT_SHEET+":"+parsed.productionDate+":sha256="+fileHash.slice(0,16)+":row="+r.excelRow
 }));
 if(!incoming.length)return {inserted:0,reason:"station_reports_already_exist",day:parsed.productionDate};
 const created=await api("reports?on_conflict=station_id,report_date",{
  method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},
  body:JSON.stringify(incoming)});
 const verify=await api("reports?select=station_id&report_date=eq."+parsed.productionDate+"&station_id=in.("+six.join(",")+")&limit=100");
 for(const id of six)if(!verify.some(x=>x.station_id===id))throw Error("Failed to verify station report "+id);
 return {inserted:created.length,verified:verify.length,day:parsed.productionDate};
}

const ids=['jizan','damad','bish','marbah','matari','muhayil'];
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return json(405,{error:'method_not_allowed'});
 const token=req.headers.get('x-daily-import-token')||'';
 if(!/^[0-9a-f]{64}$/.test(token))return json(403,{error:'forbidden'});
 try{
  if(await api('rpc/daily_import_scheduler_authorized',{method:'POST',body:JSON.stringify({p_token:token})})!==true)return json(403,{error:'forbidden'});
  const startedAt=new Date(),day=plusDays(localDate(startedAt),-1);
  const existing=await api('reports?select=station_id&report_date=eq.'+day+'&station_id=in.('+ids.join(',')+')&limit=100');
  if(ids.every(id=>existing.some(r=>r.station_id===id)))return json(200,{day,verified:6,inserted:0,reason:'already_complete'});
  const bytes=await workbookBytes(),hash=fingerprint(bytes);
  const previous=await api('source_daily_snapshots?select=report_date,stale_revision&file_sha256=eq.'+hash+'&limit=100');
  if(previous.some(r=>r.report_date!==day||r.stale_revision))return json(409,{day,error:'stale_source_revision'});
  const book=new ExcelJS.Workbook();await book.xlsx.load(bytes);
  const sheet=book.getWorksheet(REPORT_SHEET);if(!sheet)throw Error('Production sheet missing');
  const result=await syncProduction(sheet,hash,startedAt);
  const verify=await api('reports?select=station_id&report_date=eq.'+day+'&station_id=in.('+ids.join(',')+')&limit=100');
  const missing=ids.filter(id=>!verify.some(r=>r.station_id===id));
  return json(missing.length?409:200,{...result,day,verified:6-missing.length,missing});
 }catch(e){console.error('Daily import failed:',String(e?.message||e).slice(0,250));return json(500,{error:'daily_import_failed'});}
});
