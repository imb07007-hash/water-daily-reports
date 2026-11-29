const {test,expect}=require('@playwright/test');

// Local-only UI integration fixtures: no production accounts, tokens or database writes.
async function fixture(page,role='superadmin',station='jizan'){
 await page.route('**/assets/core-app.js*',route=>route.fulfill({contentType:'application/javascript',body:`
  window.__qa={role:${JSON.stringify(role)},station:${JSON.stringify(station)},changes:false,clicks:0};
  const q=window.__qa,$=id=>document.getElementById(id);
  window.WSMaintenanceHost={signedIn:()=>['ready','maintenance'].includes(document.body.dataset.auth),role:()=>q.role,stationId:()=>q.station,
   stations:()=>[{id:q.station,name:'QA station'}],userId:()=> 'qa',logo:()=>'/assets/wsc-mark.svg',
   authedFetch:async()=>new Response('[]',{status:200,headers:{'content-type':'application/json','content-range':'*/0'}})};
  window.WSPlatformHost={saveDraft:()=>{},settingsHaveChanges:()=>q.changes,stationBlueprints:()=>[],reportReadOnly:()=>null};
  const modals={dashboardBtn:'dashboardModal',archiveBtn:'archiveModal',chemicalsLink:'chemicalsModal',settingsBtn:'modalBackdrop',accountsBtn:'accountsModal',auditBtn:'auditModal'};
  for(const [id,modal] of Object.entries(modals))$(id)?.addEventListener('click',()=>{$(modal)?.classList.remove('hidden');
   if(id==='chemicalsLink'){const editor=$('chem-widget-editor');editor.hidden=true;setTimeout(()=>{editor.hidden=q.role==='admin'},400)}
   if(id==='archiveBtn')document.querySelector('[data-archive-mode="daily"]')?.click();
  });
  for(const [id,modal] of Object.entries({dashboardClose:'dashboardModal',archiveClose:'archiveModal',chemicalsClose:'chemicalsModal',resetStationsBtn:'modalBackdrop',accountsClose:'accountsModal',auditClose:'auditModal'}))$(id)?.addEventListener('click',()=>$(modal)?.classList.add('hidden'));
  for(const b of document.querySelectorAll('[data-archive-mode]'))b.addEventListener('click',()=>{for(const x of document.querySelectorAll('[data-archive-mode]'))x.setAttribute('aria-selected',String(x===b))});
  $('saveBtn').addEventListener('click',()=>q.clicks++);
 `}));
 await page.goto('/');
 await page.evaluate(role=>{document.getElementById('loginScreen').classList.add('hidden');document.body.dataset.auth=role==='maintenance'?'maintenance':'ready';if(role==='maintenance')window.WSMaintenance.open('overview')},role);
 if(role==='maintenance')return;
 await expect.poll(()=>page.evaluate(()=>window.WSShellUI.currentRoute())).toBe(role==='station'?'reports':'home');
}
const go=(page,route)=>page.evaluate(r=>window.WSShellUI.navigate(r),route);
const current=page=>page.evaluate(()=>window.WSShellUI.currentRoute());
test('all local JS and CSS load with one release version',async({page,request})=>{
 await page.goto('/');
 const urls=await page.locator('script[src^="/assets/"],link[rel="stylesheet"][href^="/assets/"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('src')||n.getAttribute('href')));
 expect(urls.length).toBeGreaterThan(20);
 const versions=new Set(urls.map(url=>new URL(url,'http://localhost').searchParams.get('v')));
 expect(versions.size).toBe(1);expect([...versions][0]).toBeTruthy();
 for(const url of urls){const response=await request.get(url);expect(response.ok(),url).toBeTruthy()}
});
test('superadmin navigation, browser back, native archive tabs and report button',async({page})=>{
 await fixture(page);
 for(const route of ['reports','dashboard','archive/daily','archive/monthly','archive/yearly','chemicals/overview','maintenance/overview','maintenance/assets','maintenance/records','maintenance/planned','maintenance/monthly','maintenance/daily','maintenance/import','admin/stations','admin/accounts','admin/audit','admin/data','home']){
  expect(await go(page,route),route).toBe(true);expect(await current(page)).toBe(route);
  await expect(page).toHaveURL(new RegExp('#ws/'+route+'$'));
 }
 await go(page,'archive/monthly');
 await page.locator('[data-archive-mode="yearly"]').click();
 expect(await current(page)).toBe('archive/yearly');
 await page.goBack();await expect.poll(()=>current(page)).toBe('archive/monthly');
 await go(page,'reports');
 const submit=page.locator('#wsV3ReportBar [data-ws-original="saveBtn"]');
 await submit.click();expect(await page.evaluate(()=>window.__qa.clicks)).toBe(1);
 await page.evaluate(()=>document.getElementById('saveBtn').disabled=true);
 await submit.click();expect(await page.evaluate(()=>window.__qa.clicks)).toBe(1);
 await expect(page.locator('#wsV3Notice')).toBeVisible();
});
test('restricted routes are not accessible by direct shell navigation',async({page})=>{
 for(const [role,denied] of [['station',['dashboard','admin/accounts','admin/audit','admin/data']],['admin',['admin/accounts','admin/audit','chemicals/entry']]]){
  await fixture(page,role);
  for(const route of denied){expect(await go(page,route),role+' '+route).toBe(false)}
  expect(await go(page,'archive/daily')).toBe(true);
  expect(await go(page,'maintenance/import')).toBe(true);
  expect(await go(page,'constructor')).toBe(false);
  await page.unroute('**/assets/core-app.js*');
 }
});
test('back navigation preserves unsaved settings when user declines',async({page})=>{
 await fixture(page);await go(page,'admin/stations');
 await page.evaluate(()=>window.__qa.changes=true);
 page.once('dialog',d=>d.dismiss());
 await page.goBack();
 await expect.poll(()=>current(page)).toBe('admin/stations');
 await expect(page).toHaveURL(/#ws\/admin\/stations$/);
});
test('maintenance internal tabs update route and Escape closes search first',async({page})=>{
 await fixture(page);await go(page,'maintenance/overview');
 await page.locator('[data-mw="tab"][data-tab="records"]').click();
 await expect.poll(()=>current(page)).toBe('maintenance/records');
 await page.keyboard.press('Control+k');
 await expect(page.locator('#wsV3Command')).toHaveClass(/open/);
 await page.keyboard.press('Escape');
 await expect(page.locator('#wsV3Command')).not.toHaveClass(/open/);
 await expect(page.locator('#maintenanceModal')).toBeVisible();
 expect(await current(page)).toBe('maintenance/records');
});
test('chemical entry waits for editor and does not steal navigation after leaving',async({page})=>{
 await fixture(page);await go(page,'chemicals/entry');
 await expect(page.locator('#chem-widget-editor')).toBeVisible();
 await go(page,'home');expect(await current(page)).toBe('home');
 await expect(page.locator('#chemicalsModal')).toBeHidden();
});

test('mobile viewport navigation opens and closes the sidebar',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await fixture(page,'station');
 await page.locator('[data-ws-open-menu]').click();
 await expect(page.locator('body')).toHaveClass(/ws-v3-nav-open/);
 await page.locator('#wsV3Nav [data-ws-to="archive/daily"]').first().click();
 await expect.poll(()=>current(page)).toBe('archive/daily');
 await expect(page.locator('body')).not.toHaveClass(/ws-v3-nav-open/);
 await expect(page.locator('#archiveModal')).toBeVisible();
});
test('maintenance-only account stays in dedicated maintenance workspace',async({page})=>{
 await fixture(page,'maintenance');
 await expect(page.locator('#maintenanceModal')).toBeVisible();
 expect(await go(page,'reports')).toBe(false);
 expect(await go(page,'admin/accounts')).toBe(false);
 await page.locator('[data-mw="tab"][data-tab="records"]').click();
 await expect.poll(()=>page.evaluate(()=>window.WSMaintenance.currentTab())).toBe('records');
});
