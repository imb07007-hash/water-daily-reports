const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const core=fs.readFileSync('assets/core-app.js','utf8');
const shell=fs.readFileSync('assets/wsc-platform-v3.js','utf8');
const intelligence=fs.readFileSync('assets/wsc-intelligence-v42.js','utf8');
const workflow=fs.readFileSync('assets/wsc-workflow-v43.js','utf8');
test('authorized archive report opens report route before changing editor selection and closing source',()=>{
 const body=core.slice(core.indexOf('async function archiveShow('),core.indexOf('async function loadCloudStations('));
 const guard=body.indexOf("if(editable&&!isSuperAdmin())");
 const route=body.indexOf("window.WSShellUI.navigate('reports')");
 const selection=body.indexOf('stationId=r.station_id');
 const close=body.indexOf('archiveClose()');
 assert.ok(guard>=0&&route>guard&&selection>route&&close>selection);
});
test('station shortcuts start a fresh archive query even during an existing request',()=>{
 assert.match(core,/searchArchive:\(\)=>\{if\(signedIn\(\)\)return archiveSearch\(\);\}/);
 for(const source of [shell,intelligence,workflow]){
  assert.ok(source.includes('void window.WSPlatformHost.searchArchive()'));
 }
 assert.match(core,/const searchVersion=\+\+archiveSearchVersion/);
});
test('cache revision applied to all four changed assets',()=>{
 const html=fs.readFileSync('index.html','utf8');
 for(const file of ['core-app','wsc-platform-v3','wsc-intelligence-v42','wsc-workflow-v43']){
  assert.ok(html.includes('/assets/'+file+'.js?v='));
  const tag=html.match(new RegExp('src="/assets/'+file+'\\.js[^"]+"'));
  assert.ok(tag&&/r=[A-Za-z0-9_-]+/.test(tag[0]),file+' must include a cache revision');
 }
});
