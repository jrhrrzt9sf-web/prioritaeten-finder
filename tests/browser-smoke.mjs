import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const endpoint = process.env.PF_CHROMIUM_CDP || 'http://127.0.0.1:9333';
const downloads=await mkdtemp(join(tmpdir(),'pf-downloads-'));
const front=process.argv[2] || 'http://127.0.0.1:3000/';
const tab=await fetch(endpoint+'/json/new?about:blank',{method:'PUT'}).then(r=>r.json());
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
const messages = new Map(), exceptions=[];
let index=0;
ws.onmessage = event => {
  const data=JSON.parse(event.data);
  if(data.id) {
    const {ok,fail}=messages.get(data.id);
    messages.delete(data.id);
    if(data.error) fail(Error(JSON.stringify(data.error)));
    else ok(data.result);
  }
  if(data.method==='Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails);
};
function c(method,params={}) {
  const id=++index;
  return new Promise((ok,fail)=>{messages.set(id,{ok,fail});ws.send(JSON.stringify({id,method,params}));});
}
async function run(expression) {
  const result=await c('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function wait(expr) {
  const until=Date.now()+15000;
  while(Date.now()<until) {
    if(await run(expr).catch(()=>false)) return;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw Error('Timed out: '+expr+' / '+(await run('document.body.innerText')).slice(-800));
}
const click=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
const action=name=>click('[data-action="'+name+'"]');
const fill=(selector,value)=>run('document.querySelector('+JSON.stringify(selector)+').value='+JSON.stringify(value));
const submit=selector=>click(selector+' button[type="submit"], '+selector+' button.primary');
const exists=selector=>'!!document.querySelector('+JSON.stringify(selector)+')';
async function viewport(width,height) {
  await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  assert.equal(await run('document.documentElement.scrollWidth <= innerWidth'),true,'Viewport overflow '+width);
}
await c('Runtime.enable');
await c('Page.enable');
await c('Network.enable');
await c('Page.navigate',{url:front});
await wait(exists('#quick'));
await run('localStorage.removeItem("pf-demo"); localStorage.removeItem("pf-session");');
await c('Page.reload',{ignoreCache:false});
await wait(exists('#quick'));
await viewport(390,844);
await viewport(820,1180);
await viewport(1440,900);
await run('navigator.serviceWorker.ready');
await wait('!!navigator.serviceWorker.controller');
const manifest=await c('Page.getAppManifest');
assert.equal(manifest.errors.length,0);
assert.equal(manifest.parsed?.scope,new URL('.',front).href);
await fill('#quick','Browser-Aufgabe');
await submit('[data-form="quick"]');
await wait('document.querySelector("#main").textContent.includes("Browser-Aufgabe")');
let id=await run('[...document.querySelectorAll(".task-title")].find(b=>b.textContent.includes("Browser-Aufgabe")).dataset.action.split(":")[1]');
await action('edit:'+id);
await fill('#task-title','Bearbeitete Browser-Aufgabe');
await submit('[data-form="task:'+id+'"]');
await wait('document.querySelector("#main").textContent.includes("Bearbeitete Browser-Aufgabe")');
await click('a[href="#vergleich"]');
await wait(exists('[data-action="compare-start"]'));
await action('compare-start');
await wait(exists('[data-action="vote:="]'));
await action('vote:=');
await wait('document.querySelector("progress").value===7');
await action('undo');
await wait('document.querySelector("progress").value===6');
await action('vote:=');
await wait('document.querySelector("progress").value===7');
await c('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
await c('Page.reload',{ignoreCache:false});
await wait(exists('[data-action="compare-start"]'));
await action('compare-start');
await wait('document.querySelector("progress").value===7');
await click('a[href="#heute"]');
await wait(exists('#quick'));
await fill('#quick','Offline-Aufgabe');
await submit('[data-form="quick"]');
await wait('document.querySelector("main").textContent.includes("Offline-Aufgabe")');
await c('Page.reload',{ignoreCache:false});
await wait('document.querySelector("main").textContent.includes("Offline-Aufgabe")');
await c('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
await click('a[href="#profil"]');
await wait(exists('#theme'));
await run('const theme = document.querySelector("#theme"); theme.value="dark"; theme.dispatchEvent(new Event("change",{bubbles:true}));');
assert.equal(await run('document.documentElement.dataset.theme'),'dark');
await c('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
await action('backup');
await new Promise(resolve=>setTimeout(resolve,900));
const backup=JSON.parse(await readFile(join(downloads,'prioritaeten-sicherung.json'),'utf8'));
assert(backup.entries.some(t=>t.data.title==='Offline-Aufgabe'));
await action('import');
await c('DOM.enable');
const root=await c('DOM.getDocument');
const file=await c('DOM.querySelector',{nodeId:root.root.nodeId,selector:'input[type=file]'});
await c('DOM.setFileInputFiles',{nodeId:file.nodeId,files:[join(downloads,'prioritaeten-sicherung.json')]});
await submit('[data-form="import"]');
await wait('document.getElementById("toast").textContent.includes("importiert")');
await action('export');
await click('button[value="CSV"]');
await new Promise(resolve=>setTimeout(resolve,800));
assert((await readFile(join(downloads,'aufgaben.csv'),'utf8')).includes('Bearbeitete Browser-Aufgabe'));
assert.equal(exceptions.length,0,JSON.stringify(exceptions));
console.log('PASS Browser: 390/820/1440 px, Manifest, Service Worker, Erstellung, Bearbeitung, Vergleich, Rückgängig, Offline-Neuladen und Fortsetzung, Dark Mode, JSON-Export/Import und CSV');
ws.close();
await fetch(endpoint+'/json/close/'+tab.id);
await rm(downloads,{recursive:true,force:true});
