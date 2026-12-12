// BSC300 aus der Android-App (geraet.js) mit nachgebildeter Brücke: bsc300Senden merkt sich den
// Auftrag, den Fortschritt spielt der Test über rpBsc300() ein – wie Bsc300Sender.kt es tut.
const {test,expect}=require('@playwright/test');
const path=require('path');
const FX=p=>path.join(__dirname,'fixtures',p);

function bruecke(o){
  const rp=window.__rp=Object.assign({calls:[],bluetooth:true,laeuft:false,antwort:''},o);
  window.RadpausenAndroid={
    config:()=>JSON.stringify({version:'1.7',web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
    karten:()=>JSON.stringify({installiert:[],laden:[],fehler:[],frei:24e9}),
    laden:()=>'',abbrechen(){},loeschen(){},gpx:()=>'',wachHalten(){},speichern(){},
    extern:u=>rp.calls.push(['extern',u]),
    routing:()=>JSON.stringify({installiert:true}),route:()=>'',routeErgebnis:()=>'',brouterOeffnen(){},
    bsc300:()=>JSON.stringify({bluetooth:rp.bluetooth,laeuft:rp.laeuft}),
    bsc300Senden:j=>{rp.calls.push(['senden',JSON.parse(j)]);if(!rp.antwort)rp.laeuft=true;return rp.antwort},
    bsc300Abbrechen:()=>{rp.calls.push(['abbrechen'])},
  };
}

async function start(page,o={}){
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.clock.install({time:new Date('2026-11-09T08:00:00+01:00')});
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({path:FX('tile.png'),headers:{'access-control-allow-origin':'*'}}));
  await page.route('**/karten.json',r=>r.fulfill({path:FX('karten.json'),headers:{'content-type':'application/json'}}));
  await page.addInitScript(()=>{window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true')});
  await page.addInitScript(bruecke,o);
  await page.goto('/');
  await page.setInputFiles('#file',FX('kurz.gpx'));
  await page.click('nav button[data-v=list]');
  await expect(page.locator('#bscsend')).toBeVisible();
  return errs;
}
const auftraege=page=>page.evaluate(()=>__rp.calls.filter(c=>c[0]==='senden').map(c=>c[1]));
const melde=(page,m)=>page.evaluate(m=>{if(m.phase==='fertig'||m.phase==='fehler')__rp.laeuft=false;rpBsc300(m)},m);

test('Strecke an den BSC300 senden: Auftrag, Fortschritt, Ergebnis',async({page})=>{
  const errs=await start(page);
  await page.click('#bscsend');
  const dlg=page.locator('#bscdlg');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#bscname')).toHaveValue('Testrunde');
  await expect(page.locator('#bscinfo')).toContainText('Punkte');
  await page.fill('#bscname','Feierabendrunde');
  await page.click('#bscok');
  const [a]=await auftraege(page);
  expect(a.name).toBe('Feierabendrunde');
  expect(a.wegpunkte).toBeUndefined();
  expect(a.punkte.length).toBeGreaterThan(10);
  expect(a.punkte[0]).toEqual([49.5,10.9,300]);
  expect(a.punkte.at(-1)[1]).toBeGreaterThan(a.punkte[0][1]);
  await expect(page.locator('#bscok')).toBeDisabled();
  await expect(page.locator('#bscabbr')).toHaveText('Abbrechen');

  await melde(page,{phase:'suche',text:'Suche den BSC300 …'});
  await expect(page.locator('#bscstand')).toHaveText('Suche den BSC300 …');
  await expect(page.locator('#bscfort')).toBeHidden();
  await melde(page,{phase:'sende',text:'Sende 40 %',anteil:0.4});
  await expect(page.locator('#bscfort')).toBeVisible();
  expect(await page.locator('#bscfort').evaluate(p=>p.value)).toBeCloseTo(0.4);
  // Zurück-Taste schließt nur den Dialog, die Übertragung läuft weiter …
  expect(await page.evaluate(()=>rpZurueck())).toBe(true);
  await expect(dlg).toBeHidden();
  expect((await page.evaluate(()=>__rp.calls)).some(c=>c[0]==='abbrechen')).toBe(false);
  // … und das Ergebnis öffnet ihn wieder
  await melde(page,{phase:'fertig',text:'„Feierabendrunde“ ist auf dem BSC300.'});
  await expect(dlg).toBeVisible();
  await expect(page.locator('#bscstand')).toHaveText('✅ „Feierabendrunde“ ist auf dem BSC300.');
  await expect(page.locator('#bscstand')).toHaveClass('ok');
  await expect(page.locator('#bscok')).toBeEnabled();
  await expect(page.locator('#bscabbr')).toHaveText('Schließen');
  await page.click('#bscabbr');
  await expect(dlg).toBeHidden();
  expect(errs).toEqual([]);
});

test('BSC300: Wegpunkte, Abbrechen, Fehler und ohne Bluetooth',async({page})=>{
  const errs=await start(page);
  await expect(page.locator('#pois li[data-i]').first()).toBeVisible();
  const orte=await page.locator('#pois li[data-i]').count();
  await page.click('#bscsend');
  await expect(page.locator('#bscwt')).toContainText(`${orte} angezeigte Orte`);
  await page.check('#bscwp');
  await page.click('#bscok');
  const [a]=await auftraege(page);
  expect(a.wegpunkte.length).toBe(orte);
  for(const w of a.wegpunkte){expect(w).toHaveLength(3);expect(typeof w[2]).toBe('string');expect(w[2].length).toBeLessThanOrEqual(40)}
  // Abbrechen geht an die App, die meldet den Fehler zurück
  await page.click('#bscabbr');
  expect((await page.evaluate(()=>__rp.calls)).filter(c=>c[0]==='abbrechen')).toHaveLength(1);
  await melde(page,{phase:'fehler',text:'Abgebrochen.'});
  await expect(page.locator('#bscstand')).toHaveText('⚠️ Abgebrochen.');
  await expect(page.locator('#bscstand')).toHaveClass('err');
  await expect(page.locator('#bscok')).toBeEnabled();
  // Die App lehnt ab (z. B. läuft schon eine Übertragung)
  await page.evaluate(()=>{__rp.antwort='Es wird gerade schon gesendet'});
  await page.click('#bscok');
  await expect(page.locator('#bscstand')).toHaveText('Es wird gerade schon gesendet');
  await expect(page.locator('#bscok')).toBeEnabled();
  await page.click('#bscabbr');
  // Ohne Bluetooth LE: Hinweis, kein Senden
  await page.evaluate(()=>{__rp.bluetooth=false;__rp.antwort=''});
  await page.click('#bscsend');
  await expect(page.locator('#bscstand')).toContainText('kein Bluetooth');
  await expect(page.locator('#bscok')).toBeDisabled();
  await page.keyboard.press('Escape');
  // Einstellungen: der Link öffnet den Dialog der App statt bsc300.html
  await page.click('#opts');
  await page.getByText('Strecke per Bluetooth an den iGPSPORT BSC300 senden').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#bscdlg')).toBeVisible();
  expect(page.url()).not.toContain('bsc300.html');
  expect(errs).toEqual([]);
});

test('Ohne BSC300-Brücke (ältere App, Browser) kein Knopf',async({page})=>{
  await page.addInitScript(()=>{window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true')});
  await page.goto('/');
  await page.setInputFiles('#file',FX('kurz.gpx'));
  await page.click('nav button[data-v=list]');
  await expect(page.locator('#sum')).toContainText('km');
  await expect(page.locator('#bscsend')).toHaveCount(0);
  await expect(page.locator('#dlg a[href="bsc300.html"]')).toHaveText('GPX per Bluetooth an den iGPSPORT BSC300 senden');
});
