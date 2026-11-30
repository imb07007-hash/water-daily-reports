#!/usr/bin/env node
'use strict';
// Source policy: Only HTTP GET to public Google Drive download; NEVER write/rename/convert.
// Destination policy: add previously-missing station/date rows only.
const ExcelJS=require('exceljs');
const core=require('./production-sync-core.cjs');
const ID=core.SOURCE_ID;
const ALLOWED_URL='https://vksbjasfoysuwxdyeaed.supabase.co';
const IDS=['jizan','damad','bish','marbah','matari','muhayil'];
 // The 17 Nov 2026 file snapshot was already manually imported as 16 Nov reports.
 // Never import that exact XLSX again under a different calendar date.
const BOOTSTRAP_IMPORTED_SOURCE_SHA='527d8e6a2f8a';
const URLS=[
 `https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t`,
 `https://drive.google.com/uc?export=download&id=${ID}&confirm=t`
];
async function getWorkbook(){
 const errors=[];
 for(const url of URLS){
  try{
   const r=await fetch(url,{method:'GET',redirect:'follow',headers:{Accept:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},signal:AbortSignal.timeout(45000)});
   if(!r.ok){errors.push('HTTP '+r.status);continue;}
   const len=Number(r.headers.get('content-length')||0);
   if(len>8000000)throw Error('XLSX too large');
   const bytes=Buffer.from(await r.arrayBuffer());
   if(bytes.length<1000||bytes.length>8000000||bytes.subarray(0,4).toString('hex')!=='504b0304'){errors.push('Google returned HTML, not Excel ('+r.status+')');continue;}
   return bytes;
  }catch(e){errors.push(e.message);}
 }
 throw Error('Read-only Google download failed: '+errors.join(' | '));
}
async function db(path,key,options={}){
 const r=await fetch(ALLOWED_URL+'/rest/v1/'+path,{
  method:options.method||'GET',
  headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',
   ...(options.method==='POST'?{'Prefer':'resolution=ignore-duplicates,return=representation'}:{})},
  body:options.body?JSON.stringify(options.body):undefined,
  signal:AbortSignal.timeout(25000)
 });
 const out=await r.text();
 if(!r.ok)throw Error('Supabase '+r.status+': '+out.slice(0,350));
 return out?JSON.parse(out):[];
}
async function main(){
 const startedAt=new Date(),targetDate=core.plusDays(core.localDate(startedAt),-1);
 const sourceOnly=process.argv.includes('--check-source');
 const dryRun=process.argv.includes('--dry-run');
 const requireComplete=process.argv.includes('--require-complete');
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 // Repeated schedules become a cheap read-only check once all six reports exist.
 if(!sourceOnly&&!dryRun){
  if(!key||key.length<25)throw Error('Protected Supabase key is missing: database writes blocked');
  const existing=await db(`reports?select=station_id,report_date,imported_from&station_id=in.(${IDS.join(',')})&report_date=eq.${targetDate}`,key);
  if(IDS.every(id=>existing.some(x=>x.station_id===id))){console.log('COMPLETE: all six station reports exist for '+targetDate+'; no source download or writes');return;}
 }
 const buffer=await getWorkbook(),hash=core.fingerprint(buffer);
 const book=new ExcelJS.Workbook();
 await book.xlsx.load(buffer);
 const sheet=book.getWorksheet(core.REPORT_SHEET);
 if(!sheet)throw Error('Required worksheet not found');
 const parsed=core.parse(sheet,startedAt);
 // Report date comes only from the scheduler's local date (yesterday in Riyadh).
 // The Excel header date is ignored completely.
 console.log(`Excel read-only check: date=${parsed.productionDate}, stations=${parsed.rows.length}, sha256=${hash.slice(0,12)}`);
 if(sourceOnly){
  console.log('Source validation passed (GET only): no database access or writes');
  return;
 }
 if(!key||key.length<25)throw Error('Protected Supabase key is missing: full validation cannot run, database writes blocked');
 const confRows=await db(`stations?select=id,active,config&id=in.(${IDS.join(',')})`,key);
 if(confRows.length!==IDS.length||confRows.some(x=>!x.active))throw Error('Station configuration invalid, no import');
 const configs=new Map(confRows.map(x=>[x.id,x.config]));
 for(const row of parsed.rows){
  const c=configs.get(row.stationId);
  if(!c||c.id!==row.stationId)throw Error('Station ID mismatch: '+row.stationId);
  const allowed=new Set((c.metrics||[]).map(x=>x.id));
  for(const m of Object.keys(row.data.metrics))if(!allowed.has(m))throw Error(`Unconfigured metric ${m} in ${row.stationId}`);
  if(row.data.groups.tanks){
   const g=(c.groups||[]).find(x=>x.id==='tanks');
   if(!g||g.items?.length!==1||g.items[0]?.id!=='tank')throw Error('Incompatible tank layout: '+row.stationId);
  }
 }
 const from=core.plusDays(parsed.productionDate,-10);
 const history=await db(`reports?select=station_id,report_date,imported_from&station_id=in.(${IDS.join(',')})&report_date=gte.${from}&order=report_date.desc&limit=150`,key);
 // Identical measurements (e.g. tank level, TDS or zero production) are valid
 // on different dates. Check only whether this exact Excel FILE revision
 // has already been imported, independent of the measurement values.
 const previousRevisions=await db(
  'reports?select=report_date,imported_from&imported_from=like.*'+hash.slice(0,16)+'*&limit=100',key
 );
 // A same-date partial import must be recoverable. Block a file only if it was used
 // under a DIFFERENT report date, or its previous date cannot be established.
 const sameFile=core.sourceRevisionAlreadyImported(hash,previousRevisions.filter(r=>r.report_date!==parsed.productionDate)) ||
   hash.startsWith(BOOTSTRAP_IMPORTED_SOURCE_SHA);
 if(sameFile){
  console.log('No import: this exact Excel file revision was imported previously or matches the protected 16 Nov bootstrap snapshot');
  if(!dryRun){if(requireComplete)throw Error('INCOMPLETE: source revision is stale and reports are missing for '+targetDate);return;}
 }
 const marker='sha256='+hash.slice(0,16);
 const exists=new Set(history.map(x=>`${x.station_id}:${x.report_date}`));
 const inserts=parsed.rows.filter(r=>!exists.has(`${r.stationId}:${parsed.productionDate}`)).map(r=>({
  station_id:r.stationId,
  report_date:parsed.productionDate,
  data:r.data,
  config_snapshot:configs.get(r.stationId),
  source:'migration',
  imported_from:`google_drive_xlsx:${ID}:${core.REPORT_SHEET}:${parsed.productionDate}:${marker}:row=${r.excelRow}`
 }));
 console.log('Import assessment:',JSON.stringify({
  reportDate:parsed.productionDate,
  selectedStations:IDS.length,
  existingReports:parsed.rows.length-inserts.length,
  plannedInserts:sameFile?0:inserts.length,
  candidateStations:sameFile?[]:inserts.map(r=>r.station_id),
  fileAlreadyUsed:sameFile,
  dryRun,
  sourceFileReadOnly:true
 }));
 if(dryRun){console.log('SAFE DRY RUN PASSED — no database POST, PATCH or DELETE');return;}
 if(sameFile){console.log('Stale source ignored; no database writes');return;}
 if(!inserts.length){console.log('All station reports already exist; no writes');return;}
 const created=await db('reports?on_conflict=station_id,report_date',key,{method:'POST',body:inserts});
 const verify=await db(`reports?select=station_id,report_date,imported_from&station_id=in.(${IDS.join(',')})&report_date=eq.${parsed.productionDate}`,key);
 for(const row of inserts){if(!verify.some(x=>x.station_id===row.station_id))throw Error('DB verification failed: '+row.station_id);}
 const missing=IDS.filter(id=>!verify.some(x=>x.station_id===id));
 if(missing.length)throw Error('INCOMPLETE: missing stations after import: '+missing.join(', '));
 console.log(`Successfully added ${created.length} reports, verified ${verify.length}, date ${parsed.productionDate}`);
}
if(require.main===module){main().catch(e=>{console.error('SYNC ERROR:',e.message);process.exitCode=1;});}
module.exports={main,getWorkbook};
