// Cockpit der Android-App (cockpit.js) mit nachgebildeter Brücke. Positionen spielt der Test über
// rpCockpit.position() ein – so wie sie sonst aus dem GPS kommen. Teststrecke tests/fixtures/haken.gpx:
// 1 km nach Osten, links 1 km nach Norden (bergauf), rechts 1,5 km nach Osten.
const {test,expect}=require('@playwright/test');
const path=require('path'),fs=require('fs');
const FX=p=>path.join(__dirname,'fixtures',p);

// WebGL für MapLibre auch ohne Grafikkarte
test.use({launchOptions:{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}});

function bruecke(o){
  const rp=window.__rp=Object.assign({calls:[],offen:null},o);
  window.RadpausenAndroid={
    config:()=>JSON.stringify({version:'1.7',web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
    karten:()=>JSON.stringify({installiert:[],laden:[],fehler:[],frei:24e9}),
    laden:()=>'',abbrechen(){},loeschen(){},gpx:()=>'',speichern(){},extern(){},
    wachHalten:b=>rp.calls.push(['wachHalten',b]),
    akku:()=>73,
    vibrieren:m=>rp.calls.push(['vibrieren',m]),
    routing:()=>JSON.stringify({installiert:true}),
    route:j=>{rp.offen=JSON.parse(j);return ''},
    routeErgebnis:id=>{const r=rp.ergebnis;rp.ergebnis=null;return r||''},
    brouterOeffnen(){},
  };
  // BRouter mit Abbiegehinweisen (turnInstructionFormat=osmand): Kreisverkehr auf halber Strecke
  window.__rpAntwort=()=>{
    const a=rp.offen,[p,q]=a.punkte,n=40,tp=[];
    for(let k=0;k<=n;k++)tp.push([p[0]+(q[0]-p[0])*k/n,p[1]+(q[1]-p[1])*k/n]);
    const m=tp[20];
    const gpx=`<?xml version="1.0" encoding="UTF-8"?>\n<!-- track-length = 4300 filtered ascend = 12 -->\n<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="BRouter-1.7.8" version="1.1">\n <rte>\n  <rtept lat="${p[0]}" lon="${p[1]}">\n   <desc>start</desc>\n   <extensions>\n    <offset>0</offset>\n   </extensions>\n  </rtept>\n  <rtept lat="${m[0].toFixed(6)}" lon="${m[1].toFixed(6)}">\n   <desc>take exit 2</desc>\n   <extensions>\n    <time>300</time>\n    <turn>RNDB2</turn>\n    <turn-angle>12</turn-angle>\n    <offset>20</offset>\n   </extensions>\n  </rtept>\n  <rtept lat="${tp[30][0].toFixed(6)}" lon="${tp[30][1].toFixed(6)}">\n   <desc>slight left</desc>\n   <extensions>\n    <turn>TSLL</turn>\n    <turn-angle>-30</turn-angle>\n    <offset>30</offset>\n   </extensions>\n  </rtept>\n </rte>\n <trk>\n  <name>brouter_trekking_0</name>\n  <trkseg>\n${tp.map((t,i)=>`   <trkpt lon="${t[1].toFixed(6)}" lat="${t[0].toFixed(6)}"><ele>${300+i/4}</ele></trkpt>`).join('\n')}\n  </trkseg>\n </trk>\n</gpx>\n`;
    rp.ergebnis=JSON.stringify({id:a.id,gpx});window.rpRouteFertig(a.id);
  };
}

async function start(page,o={}){
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.clock.install({time:new Date('2026-11-09T10:00:00+01:00')});
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({path:FX('tile.png'),headers:{'access-control-allow-origin':'*'}}));
  await page.route('**/karten.json',r=>r.fulfill({path:FX('karten.json'),headers:{'content-type':'application/json'}}));
  await page.addInitScript(ls=>{window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true');for(const [k,v] of Object.entries(ls||{}))localStorage.setItem(k,JSON.stringify(v))},o.ls);
  await page.addInitScript(bruecke,{});
  await page.goto('/');
  return errs;
}
async function gpx(page,datei){
  await page.setInputFiles('#file',FX(datei));
  await page.click('nav button[data-v=list]');
  await expect(page.locator('#ckstart')).toBeVisible();
}
// Punkt dx km östlich, dy km nördlich von 49,5° / 10,9°
const KX=111.32*Math.cos(49.5*Math.PI/180),KY=110.574;
const bei=(dx,dy)=>({lat:49.5+dy/KY,lon:10.9+dx/KX});
/** Fahrt entlang einer Liste von [dx,dy] mit tempo km/h, ab Zeit t0; gibt die Endzeit zurück */
async function fahren(page,wege,kmh,t0){
  const ps=[];let t=t0;
  for(let i=0;i<wege.length;i++){
    if(i){const [a,b]=[wege[i-1],wege[i]];t+=Math.hypot(b[0]-a[0],b[1]-a[1])/kmh*36e5}
    ps.push({...bei(...wege[i]),v:null,kurs:null,gen:5,t});
  }
  await page.evaluate(ps=>{for(const p of ps)rpCockpit.position(p)},ps);
  return t;
}
const schritte=(von,bis,f,n=10)=>Array.from({length:n+1},(_,i)=>f(von+(bis-von)*i/n));

test('Cockpit: Abzweige aus dem Verlauf, Tempo, Restweg, Ankunft, Abkommen von der Strecke',async({page})=>{
  const errs=await start(page);
  await gpx(page,'haken.gpx');
  await page.click('#ckstart');
  const ck=page.locator('#ck');
  await expect(ck).toBeVisible();
  // Der Test gibt keinen Standort frei – Positionen kommen unten über rpCockpit.position()
  await expect(page.locator('#ckat')).toHaveText('Keine Berechtigung für den Standort.');
  await expect(page.locator('#ckgesch')).toBeVisible();
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='wachHalten').at(-1))).toEqual(['wachHalten',true]);
  // Geschätzte Abzweige: links bei km 1, rechts bei km 2, Ziel bei 3,5
  const h=await page.evaluate(()=>rpCockpit.hinweise().map(h=>[h.art,Math.round(h.km*100)/100]));
  expect(h.map(x=>x[0])).toEqual(['L','R','Z']);
  expect(h[0][1]).toBeCloseTo(1,1);expect(h[1][1]).toBeCloseTo(2,1);expect(h[2][1]).toBeCloseTo(3.5,1);

  // 500 m mit 18 km/h
  const t0=await page.evaluate(()=>Date.now());
  let t=await fahren(page,schritte(0,0.5,x=>[x,0],20),18,t0);
  await expect(page.locator('#ckad')).toHaveText('500 m');
  await expect(page.locator('#ckat')).toHaveText('links abbiegen');
  await expect(page.locator('#ckabzw')).toHaveClass('ck-abzw');
  await expect(page.locator('#cktempo')).toHaveText('18,0km/h');
  await expect(page.locator('#ckrest')).toHaveText('3,0km');
  await expect(page.locator('#ckgef')).toHaveText('gefahren 0,5 km');
  await expect(page.locator('#ckzeit')).toHaveText('0:02');
  await expect(page.locator('#ckan')).toHaveText(/^\d\d:\d\d$/);
  await expect(page.locator('#ckdauer')).toHaveText(/^noch \d+ min$/);
  await expect(page.locator('#ckhm')).toHaveText('54Hm');
  await expect(page.locator('#ckakku')).toHaveText('🔋 73 %');
  await expect(page.locator('#cksonne')).toHaveText(/Sonnenuntergang 16:4\d/);
  await expect(page.locator('#ckhp svg')).toHaveCount(1);
  // Kurz vor dem Abzweig: 80 m, danach „rechts“ erst nach 1 km – kein „dann“
  t=await fahren(page,[[0.5,0],[0.92,0]],18,t);
  await expect(page.locator('#ckad')).toHaveText('80 m');
  await expect(page.locator('#ckdann')).toHaveText('');

  // Geradeaus weiter statt links: von der Strecke abgekommen → Pfeil zurück, Vibration
  t=await fahren(page,[[0.92,0],[1.08,0],[1.2,0]],18,t);
  await expect(page.locator('#ckabzw')).toHaveClass('ck-abzw ab');
  await expect(page.locator('#ckat')).toHaveText('Zurück zur Strecke');
  await expect(page.locator('#ckad')).toHaveText('200 m');
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='vibrieren').length)).toBe(1);
  // Zurück und links hoch: nächster Abzweig rechts
  t=await fahren(page,[[1.1,0],[1,0],[1,0.1],[1,0.3]],15,t);
  await expect(page.locator('#ckabzw')).toHaveClass('ck-abzw');
  await expect(page.locator('#ckat')).toHaveText('rechts abbiegen');
  await expect(page.locator('#ckad')).toHaveText('700 m');
  await expect(page.locator('#cksteig')).toHaveText('jetzt ↗ 5 %');
  expect(await page.evaluate(()=>rpCockpit.C.km)).toBeCloseTo(1.3,2);
  // Stehen: Tempo fällt auf 0, die Zeit zählt als Pause
  await page.evaluate(([p,t])=>rpCockpit.position({...p,v:0,kurs:null,gen:5,t:t+60000}),[bei(1,0.3),t]);
  await expect(page.locator('#cktempo')).toHaveText('0,0km/h');
  await expect(page.locator('#ckpause')).toHaveText(/^Pause 0:0[12]$/);

  // Karte: MapLibre läuft, Strecke und Position sind drauf
  await expect(page.locator('#ckkarte canvas')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>!!rpCockpitKarte?.getSource('strecke'))).toBe(true);
  await expect(page.locator('#ckkarte .ck-ich')).toHaveCount(1);
  // Die Karte folgt: Position im Bild, Fahrtrichtung (Norden) oben
  await expect.poll(()=>page.evaluate(()=>{const c=rpCockpitKarte.getCenter(),m=rpCockpit.C.me;return Math.abs(c.lat-m[0])+Math.abs(c.lng-m[1])<1e-5&&Math.abs(rpCockpitKarte.getBearing())<1})).toBe(true);
  await page.screenshot({path:test.info().outputPath('cockpit.png')});

  // Zurück-Taste schließt, Fahrt bleibt gespeichert
  expect(await page.evaluate(()=>rpZurueck())).toBe(true);
  await expect(ck).toBeHidden();
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='wachHalten').at(-1))).toEqual(['wachHalten',false]);
  const f=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.fahrt')));
  expect(f.km).toBeGreaterThan(1.1);
  expect(await page.evaluate(()=>localStorage.getItem('rp.ckoffen'))).toBe('null');
  expect(errs).toEqual([]);
});

test('Cockpit: Probefahrt im Zeitraffer und Wiederöffnen nach Neustart',async({page})=>{
  const errs=await start(page);
  await gpx(page,'haken.gpx');
  await page.click('#ckstart');
  await page.click('#ckprobe');
  await expect(page.locator('#cksim')).toHaveText('PROBEFAHRT ×10');
  await expect(page.locator('#ckprobe')).toHaveText('■ Probe beenden');
  // Schritte von Hand statt 20 s Uhr laufen lassen (MapLibre würde dabei jedes Bild rechnen)
  await page.evaluate(()=>{for(let i=0;i<19;i++)rpCockpit.probeSchritt()});
  // 20 Schritte × 10 s bei 18 km/h (anfangs leicht bergauf etwas langsamer) ≈ 1 km
  const km=await page.evaluate(()=>rpCockpit.C.km);
  expect(km).toBeGreaterThan(0.8);expect(km).toBeLessThan(1.05);
  await expect(page.locator('#ckat')).toHaveText(/links abbiegen|rechts abbiegen/);
  // Simulierte Uhr läuft mit: Uhrzeit etwa 3 min weiter
  await expect(page.locator('#ckuhr')).toHaveText('10:03');
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='vibrieren').length)).toBe(0);
  // Stufe umschalten, beenden: alles wie vorher (keine Position)
  await page.click('#cksim');
  await expect(page.locator('#cksim')).toHaveText('PROBEFAHRT ×30');
  await page.click('#ckprobe');
  await expect(page.locator('#cksim')).toBeHidden();
  await expect(page.locator('#ckat')).toHaveText('Suche GPS …');
  expect(await page.evaluate(()=>rpCockpit.fahrt().km)).toBe(0);

  // Echte Fahrt, dann „Neustart der App“: Cockpit geht wieder auf, Fahrt läuft weiter
  const t0=await page.evaluate(()=>Date.now());
  await fahren(page,schritte(0,0.6,x=>[x,0],12),20,t0);
  await page.reload();
  await expect(page.locator('#ck')).toBeVisible();
  expect(await page.evaluate(()=>rpCockpit.fahrt().km)).toBeCloseTo(0.6,1);
  await page.click('#ckzu');
  await expect(page.locator('#ck')).toBeHidden();
  await page.reload();
  await expect(page.locator('#ckstart')).toBeAttached();
  await expect(page.locator('#ck')).toBeHidden();
  expect(errs).toEqual([]);
});

test('Cockpit: Abbiegehinweise von BRouter werden mit der Route gespeichert',async({page})=>{
  const errs=await start(page);
  await page.click('#planen2');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  for(const lon of [10.92,10.98]){
    const box=await page.locator('#map').boundingBox();
    const pt=await page.evaluate(b=>{const p=map.latLngToContainerPoint([49.5,b]);return [p.x,p.y]},lon);
    await page.mouse.click(box.x+pt[0],box.y+pt[1]);await page.waitForTimeout(350);
  }
  await expect.poll(()=>page.evaluate(()=>!!__rp.offen)).toBe(true);
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pok')).toBeEnabled();
  await page.click('#pok');
  const r=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routen'))[0]);
  expect(r.h.map(x=>x.slice(2))).toEqual([['K',12,2],['SL',-30,0]]);
  expect(Math.abs(r.h[0][0]-4950000)).toBeLessThan(5);expect(Math.abs(r.h[0][1]-1095000)).toBeLessThan(5);
  await page.click('nav button[data-v=list]');
  await page.click('#ckstart');
  await expect(page.locator('#ckgesch')).toBeHidden();
  expect(await page.evaluate(()=>rpCockpit.hinweise().map(h=>h.art))).toEqual(['K','SL','Z']);
  await page.evaluate(()=>rpCockpit.position({lat:49.5,lon:10.93,v:5,kurs:90,gen:5,t:Date.now()}));
  await expect(page.locator('#ckat')).toHaveText('Kreisverkehr, 2. Ausfahrt');
  await expect(page.locator('#ckad')).toHaveText('1,4 km');
  await expect(page.locator('#ckpf text')).toHaveText('2');
  expect(errs).toEqual([]);
});

test('Hinweise aus BRouter-GPX lesen',async({page})=>{
  await start(page);
  const h=await page.evaluate(()=>rpHinweiseAusGpx(`<gpx xmlns="http://www.topografix.com/GPX/1/1"><rte>
    <rtept lat="49.1" lon="10.1"><desc>start</desc></rtept>
    <rtept lat="49.2" lon="10.2"><extensions><turn>TR</turn><turn-angle>88</turn-angle><offset>3</offset></extensions></rtept>
    <rtept lat="49.3" lon="10.3"><extensions><turn>TSHL</turn></extensions></rtept>
    <rtept lat="49.4" lon="10.4"><extensions><turn>BL</turn></extensions></rtept>
    <rtept lat="49.5" lon="10.5"><extensions><turn>TU</turn><turn-angle>-179</turn-angle></extensions></rtept>
    <rtept lat="49.6" lon="10.6"><extensions><turn>RNLB3</turn><turn-angle>-75</turn-angle></extensions></rtept>
  </rte></gpx>`));
  expect(h).toEqual([[4920000,1020000,'R',88,0],[4930000,1030000,'HL',-140,0],[4950000,1050000,'U',-179,0],[4960000,1060000,'K',-75,3]]);
  expect(await page.evaluate(()=>rpHinweiseAusGpx('kein xml'))).toEqual([]);
});

test('zu Fuß: kein Cockpit- und kein BSC300-Knopf, schmale Kopfleiste nur mit Symbolen',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  await start(page);
  await gpx(page,'haken.gpx');
  await page.evaluate(()=>modusSetzen('wandern'));
  await expect(page.locator('#ckstart')).toHaveCount(0);
  await expect(page.locator('#bscsend')).toHaveCount(0);
  // Kopfleiste: GPX nur als Symbol, alle Knöpfe gleich breit, Titel zweizeilig statt abgeschnitten
  await expect(page.locator('header label.btn span').nth(1)).toBeHidden();
  const b=await page.locator('header button:visible, header label.btn').evaluateAll(es=>es.map(e=>Math.round(e.getBoundingClientRect().width)));
  expect(new Set(b).size).toBe(1);
  await page.evaluate(()=>modusSetzen('rad'));
  await expect(page.locator('#ckstart')).toBeVisible();
});
