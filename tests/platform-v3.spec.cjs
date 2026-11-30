const {test,expect}=require('@playwright/test');
const SB='https://vksbjasfoysuwxdyeaed.supabase.co';
const stations=[
 {id:'jizan',name:'محطة وادي جيزان',metrics:[{id:'production',label:'الإنتاج',unit:'م³',visible:true}],groups:[],noteFields:[]},
 {id:'damad',name:'محطة سد وادي ضمد',metrics:[{id:'production',label:'الإنتاج',unit:'م³',visible:true}],groups:[],noteFields:[]}
];
const ok=(route,data)=>route.fulfill({status:200,contentType:'application/json',
 headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(data)});
async function cloud(page,role,options={}){
 await page.route(SB+'/**',async route=>{
  const url=new URL(route.request().url());
  const path=url.pathname;
  if(path==='/rest/v1/reports'&&options.reports)return options.reports(route,url);
  if(path==='/rest/v1/station_followups'&&options.followups)return options.followups(route,url);
  if(path==='/functions/v1/station-login')return ok(route,{access_token:'ws-v3-test',refresh_token:'ws-v3-refresh',expires_in:3600});
  if(path==='/auth/v1/user')return ok(route,{id:'test-user'});
  if(path==='/rest/v1/admin_users')return ok(route,['admin','superadmin'].includes(role)?[{user_id:'test-user',role}]:[]);
  if(path==='/rest/v1/station_users')return ok(route,role==='station'?[{user_id:'test-user',station_id:'jizan',username:'plant'}]:[]);
  if(path==='/rest/v1/maintenance_users')return ok(route,role==='maintenance'?[{user_id:'test-user',station_id:'jizan',username:'engineer'}]:[]);
  if(path==='/rest/v1/stations'){
   const list=role==='maintenance'||role==='station'?stations.slice(0,1):stations;
   return ok(route,list.map(s=>({id:s.id,config:s,active:true,updated_at:'2026-11-18T00:00:00Z'})));
  }
  if(path.startsWith('/rest/v1/'))return ok(route,[]);
  return ok(route,{});
 });
}
async function login(page,role='admin',options={}){
 await cloud(page,role,options);
 await page.goto('/');
 await page.locator('#loginUsername').fill('test-user');
 await page.locator('#loginPassword').fill('correct-password');
 await page.locator('#loginForm button[type="submit"]').first().click();
 await expect(page.locator('body')).toHaveAttribute('data-auth',role==='maintenance'?'maintenance':'ready');
}
test('admin opens a real executive home and navigates every existing workspace without changing the official logo',async({page})=>{
 await login(page);
 await expect(page.locator('#wsV3Home')).toBeVisible();
 await expect(page.locator('#wsV3Nav')).toBeVisible();
 await expect(page.locator('.ws-v3-logo')).toHaveAttribute('src','/assets/wsc-logo.svg?v=20261118-identity2');
 await expect(page.locator('#loginScreen .brand-logo-login')).toHaveAttribute('src','/assets/wsc-logo.svg?v=20261118-identity2');
 await page.locator('#wsV3Nav [data-ws-to="reports"]').click();
 await expect(page.locator('#wsV3ReportBar')).toBeVisible();
 await expect(page.locator('#wsV3ReportBar [data-ws-original="newBtn"]')).toBeVisible();
 await expect(page.locator('#reportSheet')).toBeVisible();
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await expect(page.locator('#archiveModal')).toHaveClass(/ws-v3-docked/);
 await page.locator('#wsV3Nav [data-ws-to="archive/monthly"]').click();
 await expect(page.locator('[data-archive-mode="monthly"]')).toHaveAttribute('aria-selected','true');
 await page.locator('#wsV3Nav [data-ws-to="dashboard"]').click();
 await expect(page.locator('#dashboardModal')).toBeVisible();
 await expect(page.locator('#dashboardModal')).toHaveClass(/ws-v3-docked/);
 await page.locator('#wsV3Nav [data-ws-to="chemicals/overview"]').first().click();
 await expect(page.locator('#chemicalsModal')).toBeVisible();
 await expect(page.locator('#chemicalsModal')).toHaveClass(/ws-v3-docked/);
 await page.locator('#wsV3Nav [data-ws-to="maintenance/overview"]').first().click();
 await expect(page.locator('#maintenanceModal')).toBeVisible();
 await expect(page.locator('#maintenanceModal')).toHaveClass(/ws-v3-docked/);
 await expect(page.locator('#mw-station')).toBeVisible();
});
test('station role receives report workspace with send button and cannot see superadmin sections',async({page})=>{
 await login(page,'station');
 await expect(page.locator('#wsV3ReportBar')).toBeVisible();
 await expect(page.locator('#wsV3ReportBar [data-ws-original="saveBtn"]')).toBeVisible();
 await expect(page.locator('#wsV3Nav [data-ws-to="dashboard"]')).toHaveCount(0);
 await expect(page.locator('#wsV3Nav [data-ws-to="admin/accounts"]')).toHaveCount(0);
 await expect(page.locator('#wsV3Nav [data-ws-to="admin/audit"]')).toHaveCount(0);
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveStation')).toBeDisabled();
});
test('superadmin can navigate to users, audit and data administration separately',async({page})=>{
 await login(page,'superadmin');
 await page.locator('#wsV3Nav [data-ws-toggle="admin"]').click();
 await page.locator('#wsV3Nav [data-ws-to="admin/accounts"]').click();
 await expect(page.locator('#accountsModal')).toBeVisible();
 await page.locator('#wsV3Nav [data-ws-to="admin/audit"]').click();
 await expect(page.locator('#auditModal')).toBeVisible();
 await page.locator('#wsV3Nav [data-ws-to="admin/data"]').click();
 await expect(page.locator('#wsV3Data')).toBeVisible();
 await expect(page.locator('#auditModal')).toBeHidden();
 await expect(page.locator('#wsV3Data [data-ws-original="backupBtn"]')).toBeVisible();
});
test('engineer retains dedicated maintenance workspace and original role protection',async({page})=>{
 await login(page,'maintenance');
 await expect(page.locator('#maintenanceModal')).toBeVisible();
 await expect(page.locator('#wsV3Nav')).toBeHidden();
 await expect(page.locator('[data-mw="tab"][data-tab="daily"]')).toBeVisible();
});
test('mobile sidebar and report submit toolbar work without overflowing the viewport',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await login(page,'station');
 await expect(page.locator('#wsV3ReportBar')).toBeVisible();
 const dimensions=await page.evaluate(()=>{
  const el=document.getElementById('wsV3ReportBar').getBoundingClientRect();
  return {top:el.top,left:el.left,right:el.right,width:innerWidth};
 });
 expect(dimensions.top).toBeGreaterThan(40);
 expect(dimensions.left).toBeGreaterThanOrEqual(-2);
 expect(dimensions.right).toBeLessThanOrEqual(dimensions.width+2);
 await page.locator('[data-ws-open-menu]').click();
 await expect(page.locator('body')).toHaveClass(/ws-v3-nav-open/);
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await expect(page.locator('body')).not.toHaveClass(/ws-v3-nav-open/);
});

test('authentic company mark and tricolor corporate language appear across pages without touching the original logo',async({page})=>{
 await login(page,'admin');
 const fullLogo=page.locator('.ws-v3-sidebar .ws-v3-logo');
 const topMark=page.locator('.ws-v4-top-signature img');
 await expect(fullLogo).toBeVisible();
 await expect(topMark).toBeVisible();
 await expect(fullLogo).toHaveAttribute('src',/\/assets\/wsc-logo\.svg/);
 await expect(topMark).toHaveAttribute('src',/\/assets\/wsc-mark\.svg/);
 const brand=await page.evaluate(()=>{
  const logo=document.querySelector('.ws-v3-sidebar .ws-v3-logo');
  const sidebar=getComputedStyle(document.querySelector('.ws-v3-sidebar'));
  const hero=getComputedStyle(document.querySelector('.ws-v3-hero'));
  const marker=getComputedStyle(document.querySelector('.ws-v4-hero-stripe'));
  return {logoFit:getComputedStyle(logo).objectFit,logoWidth:logo.getBoundingClientRect().width,
   logoLoaded:logo.complete&&logo.naturalWidth>0,
   sidebar:sidebar.backgroundImage,hero:hero.backgroundImage,
   marker:marker.backgroundImage};
 });
 expect(brand.logoLoaded).toBe(true);
 expect(brand.logoFit).toBe('contain');
 expect(brand.logoWidth).toBeGreaterThan(190);
 expect(brand.sidebar).toContain('linear-gradient');
 expect(brand.hero).toContain('linear-gradient');
 expect(brand.marker).toContain('linear-gradient');
 await expect(page.locator('#wsV4Coverage')).toBeVisible();
 await expect(page.locator('#wsV4Coverage')).toContainText('0 من 2 محطة');
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await expect(page.locator('#archiveModal')).toHaveClass(/ws-v3-docked/);
 const bar=await page.locator('#archiveModal .modal-head').evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
 expect(bar).toContain('linear-gradient');
});

test('V4.1 remembers compact sidebar preference and still permits navigation after sign-in',async({page})=>{
 await login(page,'admin');
 const sidebar=page.locator('#wsV3Sidebar');
 await expect(page.locator('#wsV41Collapse')).toBeVisible();
 const expanded=await sidebar.evaluate(el=>el.getBoundingClientRect().width);
 await page.locator('#wsV41Collapse').click();
 await expect(page.locator('body')).toHaveClass(/ws-v41-collapsed/);
 await expect.poll(()=>sidebar.evaluate(el=>el.getBoundingClientRect().width)).toBeLessThan(expanded-100);
 await expect(page.locator('.ws-v41-compact-logo')).toBeVisible();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('ws-company-ux-v41')));
 expect(saved.collapsed).toBe(true);
 await page.reload();
 // This test verifies session restoration; do not race it with a second login.
 await expect(page.locator('body')).toHaveAttribute('data-auth','ready',{timeout:20000});
 await expect(page.locator('body')).toHaveClass(/ws-v41-collapsed/);
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await page.locator('#wsV41Collapse').click();
 await expect(page.locator('body')).not.toHaveClass(/ws-v41-collapsed/);
 await expect(page.locator('.ws-v3-logo')).toBeVisible();
});
test('V4.1 restores archive filters and dashboard date when switching workspaces',async({page})=>{
 await login(page,'admin');
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await page.locator('#archiveStation').selectOption('jizan');
 await page.locator('#archiveFrom').fill('2026-10-01');
 await page.locator('#archiveTo').fill('2026-10-31');
 await page.locator('#archiveSearch').click();
 await page.locator('#wsV3Nav [data-ws-to="dashboard"]').click();
 await expect(page.locator('#dashboardModal')).toBeVisible();
 await page.locator('#dashboardDate').fill('2026-10-12');
 await page.locator('#dashboardRefresh').click();
 await page.locator('#wsV3Nav [data-ws-to="home"]').click();
 await page.locator('#wsV3Nav [data-ws-to="dashboard"]').click();
 await expect(page.locator('#dashboardDate')).toHaveValue('2026-10-12');
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect(page.locator('#archiveStation')).toHaveValue('jizan');
 await expect(page.locator('#archiveFrom')).toHaveValue('2026-10-01');
 await expect(page.locator('#archiveTo')).toHaveValue('2026-10-31');
});

const jizanReportId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const damadReportId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function reportFixture(){
 const today=new Date().toISOString().slice(0,10);
 const rows=stations.map((s,i)=>({id:i?damadReportId:jizanReportId,station_id:s.id,report_date:today,source:'public',created_at:today+'T05:00:00Z',effective_sent_at:today+'T05:00:00Z',data:{metrics:{production:i?456:123},groups:{},notes:{}},config_snapshot:s}));
 return async(route,url)=>{
  const p=url.searchParams;
  const id=p.get('id'),station=p.get('station_id'),dates=p.getAll('report_date');
  const scoped=rows.filter(r=>(!id||id==='eq.'+r.id)&&(!station||station==='eq.'+r.station_id)&&dates.every(d=>d.startsWith('eq.')?r.report_date===d.slice(3):d.startsWith('gte.')?r.report_date>=d.slice(4):d.startsWith('lte.')?r.report_date<=d.slice(4):true));
  if(dates.some(x=>x.startsWith('gte.'))&&!station)await new Promise(resolve=>setTimeout(resolve,750));
  return ok(route,scoped);
 };
}
for(const mobile of [false,true]){
 test('superadmin home opens Jizan archive and actual report despite a slow initial request '+(mobile?'mobile':'desktop'),async({page})=>{
  if(mobile)await page.setViewportSize({width:390,height:844});
  await login(page,'superadmin',{reports:reportFixture()});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.locator('#wsV3StationList [data-ws-archive-station="jizan"]').click();
  await expect(page.locator('#archiveModal')).toBeVisible();
  await expect(page.locator('#archiveStation')).toHaveValue('jizan');
  await expect(page.locator('#archiveResults [data-archive-id="'+jizanReportId+'"]')).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.locator('#archiveResults [data-archive-id="'+damadReportId+'"]')).toHaveCount(0);
  await page.locator('#archiveResults [data-archive-id="'+jizanReportId+'"]').click();
  await expect(page).toHaveURL(/#ws\/reports$/);
  await expect(page.locator('#archiveModal')).toBeHidden();
  await expect(page.locator('#stationSelect')).toHaveValue('jizan');
  await expect(page.locator('#reportSheet')).toBeVisible();
  await expect(page.locator('#reportSheet')).toContainText('123');
  expect(errors).toEqual([]);
 });
}
test('direct hash and browser history keep native archive mode and current workspace consistent',async({page})=>{
 await login(page,'superadmin');
 await page.evaluate(()=>location.hash='ws/archive/monthly');
 await expect(page.locator('#archiveModal')).toBeVisible();
 await expect(page.locator('[data-archive-mode="monthly"]')).toHaveAttribute('aria-selected','true');
 await page.locator('[data-archive-mode="yearly"]').click();
 await expect(page).toHaveURL(/#ws\/archive\/yearly$/);
 await page.goBack();
 await expect(page.locator('[data-archive-mode="monthly"]')).toHaveAttribute('aria-selected','true');
});

test('station workbench keeps the same station in reports, archives and maintenance',async({page})=>{
 await login(page,'superadmin',{reports:reportFixture()});
 await page.locator('#wsStationHub [data-ws-hub-select="damad"]').click();
 await expect(page.locator('#wsGlobalStationSelect')).toHaveValue('damad');
 await expect(page.locator('#wsHubMetrics')).toContainText('الإنتاج المسجل');
 await page.locator('[data-ws-hub-route="archive/daily"]').click();
 await expect(page.locator('#archiveStation')).toHaveValue('damad');
 await page.locator('#wsV3Nav [data-ws-to="reports"]').click();
 await expect(page.locator('#stationSelect')).toHaveValue('damad');
 await page.locator('#wsV3Nav [data-ws-to="maintenance/overview"]').first().click();
 await expect(page.locator('#mw-station')).toHaveValue('damad');
 await page.locator('[data-mw="tab"][data-tab="records"]').click();
 await expect(page).toHaveURL(/#ws\/maintenance\/records$/);
});
test('station user saves a real scoped follow-up through the UI fixture',async({page})=>{
 const records=[];
 await login(page,'station',{followups:async(route,url)=>{
  if(route.request().method()==='POST'){
   const body=JSON.parse(route.request().postData());
   expect(body.station_id).toBe('jizan');expect(body.kind).toBe('observation');
   records.push({...body,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',status:'open',created_at:new Date().toISOString()});
   return route.fulfill({status:201,body:'',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
  }
  return ok(route,records);
 }});
 await page.locator('#wsV3Nav [data-ws-to="home"]').click();
 await expect(page.locator('#wsGlobalStationSelect')).toBeDisabled();
 await expect(page.locator('#wsHubStation option')).toHaveCount(1);
 await page.locator('.ws-hub-add summary').click();
 await page.locator('#wsHubForm input[name="title"]').fill('QA inspection note');
 await page.locator('#wsHubForm textarea[name="description"]').fill('Scoped fixture only');
 await page.locator('#wsHubForm button[type="submit"]').click();
 await expect(page.locator('#wsHubRegisterList')).toContainText('QA inspection note');
 await expect(page.locator('[data-ws-hub-record]')).toHaveCount(0);
});
test('superadmin closes a follow-up with a documented corrective action',async({page})=>{
 const rec={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',station_id:'jizan',kind:'observation',title:'QA follow-up',description:'test only',priority:'normal',status:'open',created_at:new Date().toISOString()};
 await login(page,'superadmin',{followups:async(route)=>{
  if(route.request().method()==='PATCH'){Object.assign(rec,JSON.parse(route.request().postData()));return ok(route,[rec]);}
  return ok(route,[rec]);
 }});
 await page.locator('[data-ws-hub-select="jizan"]').click();
 await expect(page.locator('#wsHubRegisterList')).toContainText('QA follow-up');
 page.once('dialog',d=>d.accept('QA documented action'));
 await page.locator('[data-ws-hub-status="closed"]').click();
 await expect(page.locator('#wsHubRegisterList')).toContainText('QA documented action');
 await expect(page.locator('[data-ws-hub-status="closed"]')).toHaveCount(0);
});


test('V5 station hub opens filtered records, previews stock and restores station context',async({page})=>{
 await login(page,'admin');
 await page.route(SB+'/rest/v1/chemical_inventory?**',route=>ok(route,[
 {id:'1',station_id:'jizan',material:'PAC',stage:'PRE',coverage_days:12,reading_date:'2026-11-29',quantity:1,unit:'طن'},
 {id:'2',station_id:'jizan',material:'Polymer',stage:'PRE',coverage_days:65,reading_date:'2026-11-29',quantity:5,unit:'طن'},
 {id:'3',station_id:'damad',material:'Other station',stage:'PRE',coverage_days:2,reading_date:'2026-11-29',quantity:2,unit:'طن'}
 ].filter(r=>!new URL(route.request().url()).searchParams.get('station_id')||new URL(route.request().url()).searchParams.get('station_id')==='eq.'+r.station_id)));
 await page.route(SB+'/rest/v1/maintenance_monthly_summary?**',route=>ok(route,[{work_count:61,done_count:60,not_done_count:1,needs_cm_count:0}]));
 await page.locator('[data-ws-hub-select="jizan"]').click();
 await expect(page.locator('#wsHubMetrics [data-hub-detail="low"]')).toBeVisible();
 await page.locator('[data-hub-preview="low"]').click();
 await expect(page.locator('.ws-hub-preview')).toContainText('PAC');
 await expect(page.locator('.ws-hub-preview')).not.toContainText('Polymer');
 await page.locator('[data-preview-close]').click();
 await page.locator('#wsHubMetrics [data-hub-detail="low"]').click();
 await expect(page.locator('#chemicalsModal')).toBeVisible();
 await expect(page.locator('#chem-widget-stationFilter')).toHaveValue('jizan');
 await expect(page.locator('#chem-widget-riskFilter')).toHaveValue('critical');
 await expect(page.locator('#chem-widget-plantGrid')).toContainText('PAC');
 await expect(page.locator('#chem-widget-plantGrid')).not.toContainText('Polymer');
 await expect(page.locator('#wsV3Breadcrumb')).toContainText('المخزون المنخفض');
 await page.locator('[data-ws-hub-back]').click();
 await expect(page.locator('#wsHubStation')).toHaveValue('jizan');
 await page.locator('[data-hub-detail="maintenance"]').click();
 await expect(page.locator('#mw-station')).toHaveValue('jizan');
 await expect(page.locator('#mw-period')).toHaveValue(/^\d{4}-\d{2}$/);
 await expect(page.locator('#mw-status')).toHaveValue('');
 await expect(page).toHaveURL(/#ws\/maintenance\/records\?station=jizan/);
});

test('V5 mobile long station breadcrumbs and archive header never overlap content',async({page})=>{
 await page.setViewportSize({width:360,height:780});
 await login(page,'superadmin');
 await page.locator('[data-ws-hub-select="jizan"]').click();
 await expect(page.locator('#wsHubMetrics [data-hub-detail="production"]')).toBeVisible();
 await page.evaluate(()=>{
  const station=document.querySelector('#wsGlobalStationSelect option[value="jizan"]');
  if(station)station.textContent='وحدة تنقية المياه السطحية في سد وادي جيزان';
  const crumb=document.querySelector('#wsV3Breadcrumb [aria-current="page"]');
  if(crumb)crumb.textContent='وحدة تنقية المياه السطحية في سد وادي جيزان';
 });
 await page.locator('#wsHubMetrics [data-hub-detail="production"]').click();
 await expect(page.locator('#archiveModal')).toBeVisible();
 await expect(page.locator('#wsExcelArchiveLink')).toBeVisible();
 await page.evaluate(()=>{
  const crumb=document.querySelector('#wsV3Breadcrumb [data-ws-hub-back]');
  if(crumb)crumb.textContent='وحدة تنقية المياه السطحية في سد وادي جيزان';
 });
 for(const width of [320,360,390,430,720]){
  await page.setViewportSize({width,height:780});
  const dims=await page.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   const top=rect('.ws-v3-topbar'),title=rect('.ws-v3-title-area'),crumb=rect('#wsV3Breadcrumb'),head=rect('#archiveModal .modal-head'),actions=rect('.ws-v3-top-actions'),heading=rect('#archiveModal .modal-head h2'),excel=rect('#wsExcelArchiveLink');
   return {top:top.bottom,titleTop:title.top,titleBottom:title.bottom,crumbBottom:crumb.bottom,headTop:head.top,headingHeight:heading.height,excelTop:excel.top,headingBottom:heading.bottom,actionsRight:actions.right,actionsLeft:actions.left,width:innerWidth,scrollWidth:document.documentElement.scrollWidth};
  });
  expect(dims.titleBottom).toBeLessThanOrEqual(dims.top+1);
  expect(dims.crumbBottom).toBeLessThanOrEqual(dims.top+1);
  expect(dims.headTop).toBeGreaterThanOrEqual(dims.top-1);
  expect(dims.headingHeight).toBeLessThanOrEqual(48);
  expect(dims.excelTop).toBeGreaterThanOrEqual(dims.headingBottom-1);
  expect(dims.actionsRight).toBeLessThanOrEqual(width+1);
  expect(dims.actionsLeft).toBeGreaterThanOrEqual(-1);
  expect(dims.scrollWidth).toBeLessThanOrEqual(width+1);
 }
});
