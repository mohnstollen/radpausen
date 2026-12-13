// App-Update (update.js) mit nachgebildeter Brücke window.RadpausenAndroid (Gegenstück zu
// android/app/…/Aktualisierung.kt) und nachgebildeter Release-Liste von GitHub.
const {test,expect}=require('@playwright/test');

const SHA='ab'.repeat(32);
const RELEASES=[
  {tag_name:'karten-2026-12-02',assets:[{name:'karten.json'}]},
  {tag_name:'app-1.15',draft:false,prerelease:false,published_at:'2026-11-05T10:00:00Z',body:'Android-App: …\n\nÄnderungen seit app-1.12:\n- Modus „zu Fuß“\n- Cockpit <b>neu</b>',
    assets:[{name:'radpausen.apk',size:9*2**20,digest:'sha256:'+SHA,browser_download_url:'https://github.com/mohnstollen/radpausen/releases/download/app-1.15/radpausen.apk'}]},
  {tag_name:'app-1.16',draft:true,assets:[{name:'radpausen.apk',browser_download_url:'x'}]},
  {tag_name:'app-1.12',published_at:'2026-10-01T10:00:00Z',body:'',
    assets:[{name:'radpausen.apk',browser_download_url:'https://github.com/mohnstollen/radpausen/releases/download/app-1.12/radpausen.apk'}]},
];

function bruecke(o){
  const rp=window.__rp={calls:[]};
  window.RadpausenAndroid={
    config:()=>JSON.stringify({version:'1.'+o.nr,nr:o.nr,repo:'mohnstollen/radpausen',debug:false,web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
    karten:()=>JSON.stringify({installiert:[],laden:[],fehler:[],frei:24e9}),
    gpx:()=>'',
    updateLaden:j=>{rp.calls.push(['laden',JSON.parse(j)]);return ''},
    updateAbbrechen:()=>rp.calls.push(['abbrechen']),
  };
}

async function start(page,{nr=12,releases=RELEASES,status=200,zuletzt}={}){
  const errs=[],anfragen=[];
  page.on('pageerror',e=>errs.push(e.message));
  await page.clock.install({time:new Date('2026-11-09T08:00:00+01:00')});
  await page.route('https://tile.openstreetmap.org/**',r=>r.abort());
  await page.route('**/karten.json',r=>r.fulfill({status:404,body:''}));
  await page.route('https://api.github.com/**',r=>{anfragen.push(r.request().url());
    return r.fulfill({status,body:JSON.stringify(releases),headers:{'content-type':'application/json','access-control-allow-origin':'*'}})});
  await page.addInitScript(z=>{window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true');if(z)localStorage.setItem('rp.upd.t',String(z))},zuletzt);
  await page.addInitScript(bruecke,{nr});
  await page.goto('/');
  return {errs,anfragen};
}

test('Neue Version: Hinweis nach dem Start, Änderungen, Laden mit Fortschritt',async({page})=>{
  const {errs,anfragen}=await start(page);
  await expect(page.locator('#updhinweis')).toHaveCount(0);
  await page.clock.runFor(6000);
  await expect(page.locator('#updhinweis')).toContainText('Radpausen 1.15 ist da');
  expect(anfragen).toEqual(['https://api.github.com/repos/mohnstollen/radpausen/releases?per_page=30']);
  await page.locator('#updansehen').click();
  const d=page.locator('#upddlg');
  await expect(d).toBeVisible();
  await expect(d.locator('h2')).toHaveText('Radpausen 1.15');
  await expect(d).toContainText('Installiert ist 1.12. Veröffentlicht am 5. November 2026 · 9 MB');
  await expect(d.locator('#updlist li')).toHaveText(['Modus „zu Fuß“','Cockpit <b>neu</b>']);
  await d.getByRole('button',{name:'Jetzt aktualisieren'}).click();
  expect(await page.evaluate(()=>__rp.calls)).toEqual([['laden',{url:'https://github.com/mohnstollen/radpausen/releases/download/app-1.15/radpausen.apk',sha256:SHA,nr:15}]]);
  await expect(d.getByRole('button',{name:'Jetzt aktualisieren'})).toBeDisabled();
  await page.evaluate(()=>rpUpdate({phase:'laden',text:'4 MB von 9 MB geladen',anteil:0.45}));
  await expect(d.locator('#updstand')).toHaveText('4 MB von 9 MB geladen');
  await expect(d.locator('#updfort')).toHaveJSProperty('value',0.45);
  // Abbrechen während des Ladens geht an die App
  await d.getByRole('button',{name:'Abbrechen'}).click();
  expect((await page.evaluate(()=>__rp.calls)).at(-1)).toEqual(['abbrechen']);
  await page.evaluate(()=>rpUpdate({phase:'fehler',text:'Abgebrochen'}));
  await expect(d.locator('#updstand')).toHaveText('⚠️ Abgebrochen');
  await expect(d.getByRole('button',{name:'Jetzt aktualisieren'})).toBeEnabled();
  await d.getByRole('button',{name:'Jetzt aktualisieren'}).click();
  await page.evaluate(()=>rpUpdate({phase:'installieren',text:'Installieren …',anteil:1}));
  await expect(d.locator('#updstand')).toContainText('bitte im Fenster von Android bestätigen');
  expect(errs).toEqual([]);
});

test('„Später“ blendet den Hinweis für diese Version aus, die Suche in den Einstellungen bleibt',async({page})=>{
  await start(page);
  await page.clock.runFor(6000);
  await page.locator('#updweg').click();
  await expect(page.locator('#updhinweis')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('rp.upd.spaeter'))).toBe('15');
  // Am nächsten Tag wieder geprüft, aber kein Hinweis für dieselbe Version
  await page.evaluate(()=>rpUpdatePruefen(false));
  await page.waitForTimeout(200);
  await expect(page.locator('#updhinweis')).toHaveCount(0);
  await page.locator('#opts').click();
  await expect(page.locator('#uinfo')).toHaveText('Installiert: Version 1.12. Neu: Version 1.15.');
  await page.locator('#usuche').click();
  await expect(page.locator('#upddlg')).toBeVisible();
  await expect(page.locator('#dlg')).not.toBeVisible();
});

test('Aktuelle Version, Fehler und höchstens eine automatische Prüfung am Tag',async({page})=>{
  const {anfragen}=await start(page,{nr:15,zuletzt:Date.parse('2026-11-09T01:00:00+01:00')});
  await page.clock.runFor(6000);
  expect(anfragen).toEqual([]);
  await page.locator('#opts').click();
  await expect(page.locator('#uinfo')).toHaveText('Installiert: Version 1.15.');
  await page.locator('#usuche').click();
  await expect(page.locator('#uinfo')).toHaveText('Installiert: Version 1.15. Das ist die neueste Version.');
  await expect(page.locator('#upddlg')).not.toBeVisible();
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**',r=>r.fulfill({status:403,body:'{}'}));
  await page.locator('#usuche').click();
  await expect(page.locator('#uinfo')).toContainText('Keine Verbindung zu GitHub');
});

test('Ohne Update-Brücke (ältere App, Browser): kein Abschnitt, keine Anfrage',async({page})=>{
  const anfragen=[];
  await page.route('https://api.github.com/**',r=>{anfragen.push(1);return r.abort()});
  await page.addInitScript(()=>{window.RP_NO_SW=true});
  await page.goto('/');
  await page.locator('#opts').click();
  await expect(page.locator('#usec')).toHaveCount(0);
  expect(anfragen).toEqual([]);
});
