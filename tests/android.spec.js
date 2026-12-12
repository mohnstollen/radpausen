// Android-App: index.html + karten.js mit nachgebildeter Brücke window.RadpausenAndroid
// (Gegenstück zu android/app/…/Bruecke.kt). Kartenverzeichnis aus tests/fixtures/karten.json,
// Vektorkacheln aus tests/fixtures/karte/ (erzeugt mit tests/fixtures/make_karte.py).
const {test,expect}=require('@playwright/test');
const path=require('path'),fs=require('fs');
const FX=p=>path.join(__dirname,'fixtures',p);
const KATALOG=JSON.parse(fs.readFileSync(FX('karten.json'),'utf8'));
const reg=id=>KATALOG.regionen.find(r=>r.id===id);

// WebGL für MapLibre auch ohne Grafikkarte
test.use({launchOptions:{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}});

/** Nachgebildete App: merkt sich Aufrufe in window.__rp.calls, Downloads laufen bis __rpFertig(id). */
function bruecke(o){
  const rp=window.__rp=Object.assign({installiert:[],laden:[],fehler:[],frei:24e9,calls:[],reg:{},gpx:''},o);
  const changed=()=>setTimeout(()=>window.rpKartenGeaendert&&window.rpKartenGeaendert(),0);
  window.RadpausenAndroid={
    config:()=>JSON.stringify({version:'1.7',web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
    karten:()=>JSON.stringify({installiert:rp.installiert,laden:rp.laden,fehler:rp.fehler,frei:rp.frei}),
    laden:(json,wlan)=>{const r=JSON.parse(json);rp.calls.push(['laden',r,wlan]);rp.reg[r.id]=r;
      rp.laden.push({id:r.id,name:r.name,v:r.v,bytes:0,gesamt:r.bytes,status:'lädt'});return ''},
    abbrechen:id=>{rp.calls.push(['abbrechen',id]);rp.laden=rp.laden.filter(x=>x.id!==id)},
    loeschen:id=>{rp.calls.push(['loeschen',id]);rp.installiert=rp.installiert.filter(x=>x.id!==id);changed()},
    gpx:()=>{const g=rp.gpx;rp.gpx='';return g},
    speichern:(n,t)=>rp.calls.push(['speichern',n,t]),
    wachHalten:b=>rp.calls.push(['wachHalten',b]),
    extern:u=>rp.calls.push(['extern',u]),
  };
  window.__rpFortschritt=(id,b)=>{rp.laden.find(x=>x.id===id).bytes=b};
  window.__rpFertig=id=>{const r=rp.reg[id];rp.laden=rp.laden.filter(x=>x.id!==id);
    const {url,sha256,...meta}=r;rp.installiert.push(Object.assign(meta,{geladen:Date.now()}));changed()};
}

async function start(page,o={}){
  const errs=[],warn=[];
  page.on('pageerror',e=>errs.push(e.message));
  page.on('console',m=>{if(/Offline-Karte/.test(m.text()))warn.push(m.text())});
  await page.clock.install({time:new Date('2026-11-09T08:00:00+01:00')});
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({path:FX('tile.png'),headers:{'access-control-allow-origin':'*'}}));
  await page.route('**/karten.json',r=>o.ohneKatalog?r.fulfill({status:404,body:'Not Found'}):r.fulfill({path:FX('karten.json'),headers:{'content-type':'application/json'}}));
  // Kacheln holt MapLibre aus einem Web Worker – deshalb am Kontext abfangen
  await page.context().route('**/karte/**',r=>{
    const m=new URL(r.request().url()).pathname.match(/\/karte\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
    const f=m&&FX(`karte/${m[1]}/${m[2]}/${m[3]}.pbf`);
    return r.fulfill({body:f&&fs.existsSync(f)?fs.readFileSync(f):Buffer.alloc(0),headers:{'content-type':'application/x-protobuf'}});
  });
  await page.addInitScript(o=>{
    window.RP_NO_SW=true;
    if(o.kstart)localStorage.setItem('rp.kstart','true');
  },o);
  await page.addInitScript(bruecke,o.rp||{});
  await page.goto('/');
  return {errs,warn};
}
const calls=(page,name)=>page.evaluate(n=>__rp.calls.filter(c=>c[0]===n),name);
const installiert=(id,v)=>{const {url,sha256,...r}=reg(id);return Object.assign(r,{v,geladen:0})};

test('Erster Start: Region am Standort wird angeboten und heruntergeladen',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:49.5,longitude:10.95});
  const tiles=[];page.on('request',r=>{const m=r.url().match(/\/data\/t\/(\w+)\.json$/);if(m)tiles.push(m[1])});
  const {errs}=await start(page);
  const d=page.locator('#dlgStart');
  await expect(d).toBeVisible();
  await expect(d).toContainText('Du bist in Mittelfranken');
  await expect(d.locator('li.kr')).toContainText('Bayern');
  await d.getByRole('button',{name:'Mittelfranken herunterladen, 78 MB'}).click();
  const [[,r,wlan]]=await calls(page,'laden');
  expect(r).toMatchObject({id:'mittelfranken',name:'Mittelfranken',v:'2026-12-02',bytes:81788928,
    url:'https://example.invalid/karten-2026-12-02/mittelfranken.pmtiles',sha256:reg('mittelfranken').sha256});
  expect(r.poly).toEqual(reg('mittelfranken').poly);
  expect(wlan).toBe(false);
  await expect(d.locator('li.kr')).toContainText('lädt');
  // Fortschritt (die Seite fragt jede Sekunde nach)
  await page.evaluate(()=>__rpFortschritt('mittelfranken',40894464));
  await page.clock.runFor(1500);
  await expect(d.locator('li.kr')).toContainText('39 MB von 78 MB · lädt');
  await expect(d.locator('progress')).toHaveAttribute('value','50');
  // Die Ortsdaten der Region werden gleich mit gespeichert
  await expect.poll(()=>tiles.sort()).toEqual(['494_109','495_109']);
  await page.evaluate(()=>__rpFertig('mittelfranken'));
  await expect(d.locator('li.kr')).toContainText('✓ offline');
  await d.getByRole('button',{name:'Später'}).click();
  await expect(d).toBeHidden();
  // Kein zweites Mal
  await page.reload();
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#dlgStart')).toBeHidden();
  expect(errs).toEqual([]);
});

test('Ohne Standort: Hinweis und Auswahl aus allen Regionen',async({page})=>{
  await start(page);
  const d=page.locator('#dlgStart');
  await expect(d).toContainText('Der Standort ist nicht verfügbar');
  await d.getByRole('button',{name:'Andere Region'}).click();
  const k=page.locator('#dlgK');
  await expect(k).toBeVisible();
  await expect(k.locator('#kinst')).toBeHidden();
  await expect(k.locator('#kspeicher')).toHaveText('frei 22,4 GB');
  // Deutschland ist aufgeklappt, darin Länder ohne Unterteilung und Bayern mit Regierungsbezirken
  await expect(k.locator('#kbaum > details > summary')).toHaveText('Deutschland 5 Regionen');
  await expect(k.locator('#kbaum > details > ul > li .kt b')).toHaveText(['Berlin','Brandenburg (mit Berlin)']);
  const by=k.locator('details details').filter({hasText:'Bayern'});
  await expect(by.locator('li.kr').first()).toBeHidden();
  await by.locator('summary').click();
  await expect(by.locator('li.kr .kt b')).toHaveText(['Mittelfranken','Oberfranken','Oberpfalz']);
  await expect(by.locator('li.kr').nth(1).locator('button')).toHaveText('⬇ 67 MB');
  // Nur über WLAN
  await k.locator('#kwlan').check();
  await by.getByRole('button',{name:'Oberfranken herunterladen, 67 MB'}).click();
  expect((await calls(page,'laden'))[0][2]).toBe(true);
  await expect(k.locator('#kinst li.kr')).toContainText('Oberfranken');
  // Abbrechen
  await k.locator('#kinst').getByRole('button',{name:'Oberfranken: Download abbrechen'}).click();
  expect(await calls(page,'abbrechen')).toEqual([['abbrechen','oberfranken']]);
  await expect(k.locator('#kinst')).toBeHidden();
  await k.getByRole('button',{name:'Fertig'}).click();
  expect(await page.evaluate(()=>localStorage.getItem('rp.kstart'))).toBe('true');
});

test('Noch kein Kartenstand auf dem Server: verständlicher Hinweis statt „ohne Netz“',async({page})=>{
  await start(page,{ohneKatalog:true});
  await expect(page.locator('#dlgStart')).toBeVisible();
  await expect(page.locator('#sinhalt')).toContainText('noch keine Offline-Karten');
  // Beim nächsten Start (wenn es Karten gibt) wird wieder angeboten
  expect(await page.evaluate(()=>localStorage.getItem('rp.kstart'))).toBeNull();
});

test('Strecke durch zwei Regionen: fehlende Offline-Karten werden angezeigt und geladen',async({page})=>{
  await start(page,{kstart:true});
  await expect(page.locator('#dlgStart')).toBeHidden();
  await page.setInputFiles('#file',FX('lang.gpx'));
  const n=page.locator('#knote');
  await expect(n).toHaveText(/Offline-Karte fehlt für Mittelfranken \(78 MB\), Oberpfalz \(64 MB\)\./);
  await n.getByRole('button',{name:'Laden'}).click();
  expect((await calls(page,'laden')).map(c=>c[1].id)).toEqual(['mittelfranken','oberpfalz']);
  await expect(n).toContainText('Wird geladen: Mittelfranken, Oberpfalz');
  await page.evaluate(()=>{__rpFertig('mittelfranken');__rpFertig('oberpfalz')});
  await expect(n).toBeHidden();
  // Im Dialog: Vorschläge für die Strecke, installierte Regionen
  await page.click('#opts');
  await expect(page.locator('#kinfo')).toHaveText('2 Regionen gespeichert (142 MB): Mittelfranken, Oberpfalz.');
  await page.click('#kopen');
  const k=page.locator('#dlgK');
  await expect(k.locator('#kvor')).toContainText('Für „Lange Testrunde“');
  await expect(k.locator('#kinst li.kr .kt b')).toHaveText(['Mittelfranken','Oberpfalz']);
  await expect(k.locator('#kspeicher')).toHaveText('Belegt 142 MB · frei 22,4 GB');
});

test('Installierte Karte: Vektorkarte, Update und Löschen',async({page})=>{
  const tiles=new Set();page.context().on('request',r=>{const m=r.url().match(/\/karte\/(\d+\/\d+\/\d+)\.pbf$/);if(m)tiles.add(m[1])});
  const {errs,warn}=await start(page,{kstart:true,rp:{installiert:[installiert('mittelfranken','2026-11-01')]}});
  await page.setInputFiles('#file',FX('kurz.gpx'));
  await expect(page.locator('#knote')).toBeHidden();
  await page.click('nav button[data-v=map]');
  await expect(page.locator('.leaflet-gl-layer canvas')).toHaveCount(1);
  // Leaflet-Zoom 12 = MapLibre-Zoom 11
  await expect.poll(()=>[...tiles].some(t=>t.startsWith('11/'))).toBe(true);
  // Näher heran (MapLibre 14): Radweg, Feldweg, Gebäude aus den Kacheln sind gezeichnet
  await page.evaluate(()=>map.setView([49.5,10.93],15,{animate:false}));
  await expect.poll(()=>[...tiles].some(t=>t.startsWith('14/'))).toBe(true);
  await expect.poll(()=>page.evaluate(()=>rpKarte().loaded()&&rpKarte().areTilesLoaded()&&!rpKarte().isMoving())).toBe(true);
  // Beschriftungen setzt MapLibre erst nach den Flächen – deshalb abwarten
  await expect.poll(()=>page.evaluate(()=>[...new Set(rpKarte().queryRenderedFeatures().map(f=>f.layer.id))]),{timeout:15000})
    .toEqual(expect.arrayContaining(['land','wiese','radweg','feldweg','strasse','strasse-rand','strassen-name','fussweg']));
  await page.screenshot({path:test.info().outputPath('karte.png')});
  expect(warn).toEqual([]);
  // Neuer Stand im Verzeichnis → Aktualisieren
  await page.click('#opts');
  await page.click('#kopen');
  const row=page.locator('#kinst li.kr');
  await expect(row).toContainText('Stand 1.11.2026');
  await row.getByRole('button',{name:'Aktualisieren · 78 MB'}).click();
  expect((await calls(page,'laden'))[0][1].id).toBe('mittelfranken');
  await page.evaluate(()=>{__rp.installiert=[];__rpFertig('mittelfranken')});
  await expect(row).toContainText('✓ offline');
  // Löschen (mit Rückfrage)
  page.once('dialog',dl=>dl.accept());
  await row.getByRole('button',{name:'Mittelfranken löschen'}).click();
  expect(await calls(page,'loeschen')).toEqual([['loeschen','mittelfranken']]);
  await expect(page.locator('#kinst')).toBeHidden();
  await expect(page.locator('.leaflet-gl-layer')).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('App-Brücke: GPX aus anderer App, Export, Unterwegs-Modus, Zurück-Taste',async({page})=>{
  const gpx=fs.readFileSync(FX('kurz.gpx'),'utf8');
  await start(page,{kstart:true,rp:{gpx:JSON.stringify({name:'kurz.gpx',text:gpx})}});
  await expect(page.locator('#title')).toHaveText('Testrunde');
  await expect(page.locator('#pois li[data-i]')).toHaveCount(11);
  await expect(page.locator('#tipp')).toBeHidden();
  // Ortsdaten kommen von der Web-Adresse aus config()
  await page.click('#opts');
  await page.click('#export');
  const [[,name,text]]=await calls(page,'speichern');
  expect(name).toBe('Testrunde - Radpausen.gpx');
  expect(text.match(/<wpt /g)).toHaveLength(11);
  expect(await page.evaluate(()=>rpZurueck())).toBe(true);
  await expect(page.locator('#dlg')).toBeHidden();
  expect(await page.evaluate(()=>rpZurueck())).toBe(false);
  await page.click('#locate');
  expect(await calls(page,'wachHalten')).toEqual([['wachHalten',true]]);
  // Zweite Datei, während die App läuft
  await page.evaluate(g=>{__rp.gpx=JSON.stringify({name:'Neu.gpx',text:g.replace('Testrunde','Zweite Runde')});rpGpxDa()},gpx);
  await expect(page.locator('#title')).toHaveText('Zweite Runde');
});

test('Markierte Routen: mit dem Rad Radrouten, zu Fuß Wanderwege mit Wegzeichen, abschaltbar',async({page})=>{
  const mlWarn=[];page.on('console',m=>{if(m.type()==='warning'&&/image|layer|expression/i.test(m.text()))mlWarn.push(m.text())});
  const {errs,warn}=await start(page,{kstart:true,rp:{installiert:[installiert('mittelfranken','2026-11-01')]}});
  await page.setInputFiles('#file',FX('kurz.gpx'));
  await page.click('nav button[data-v=map]');
  await expect(page.locator('.leaflet-gl-layer canvas')).toHaveCount(1);
  await page.evaluate(()=>map.setView([49.5,10.95],15,{animate:false}));
  const ebenen=async()=>{
    await expect.poll(()=>page.evaluate(()=>rpKarte().loaded()&&rpKarte().areTilesLoaded()&&!rpKarte().isMoving())).toBe(true);
    await page.waitForTimeout(800); // Beschriftungen und Wegzeichen kommen nach den Linien
    return page.evaluate(()=>[...new Set(rpKarte().queryRenderedFeatures().map(f=>f.layer.id))]);
  };
  // Mit dem Rad: Radrouten (D-Route 5, MTB-Trail) mit Nummer, keine Wanderwege
  await expect.poll(ebenen,{timeout:15000}).toEqual(expect.arrayContaining(['radroute','radroute-name']));
  let e=await ebenen();
  expect(e).not.toContain('wanderroute');
  expect(e).not.toContain('wanderroute-zeichen');
  const rad=await page.evaluate(()=>rpKarte().queryRenderedFeatures({layers:['radroute']}).map(f=>[f.properties.ref||f.properties.name,f.properties.mtb||0]));
  expect(rad).toEqual(expect.arrayContaining([['D5',0],['Trail',1]]));
  await page.screenshot({path:test.info().outputPath('radrouten.png')});
  // Zu Fuß: Wanderwege mit ihren Wegzeichen, die Radrouten verschwinden
  await page.click('#opts');
  await page.locator('#dlg .modus label').filter({hasText:'zu Fuß'}).click();
  await expect(page.locator('#kroute')).toBeChecked();
  await page.click('#dlg .primary');
  await expect.poll(ebenen,{timeout:15000}).toEqual(expect.arrayContaining(['wanderroute','wanderroute-zeichen','wanderroute-name']));
  e=await ebenen();
  expect(e).not.toContain('radroute');
  expect(await page.evaluate(()=>['osmc:red:white:red_bar','osmc:blue:white:blue_bar:E8:black'].map(i=>rpKarte().hasImage(i)))).toEqual([true,true]);
  await page.evaluate(()=>map.setView([49.5,10.93],17,{animate:false}));
  await ebenen();
  await page.screenshot({path:test.info().outputPath('wanderwege.png')});
  // Abschalten: keine Routen mehr, der Schalter bleibt gespeichert
  await page.click('#opts');
  await page.locator('#kroute').uncheck();
  await page.click('#dlg .primary');
  await expect.poll(async()=>(await ebenen()).filter(id=>/route/.test(id)),{timeout:15000}).toEqual([]);
  expect(await page.evaluate(()=>localStorage.getItem('rp.kroute'))).toBe('false');
  expect(warn).toEqual([]);
  expect(mlWarn).toEqual([]);
  expect(errs).toEqual([]);
});

test('Wegzeichen aus osmc:symbol: Hintergrund, Form, Text, immer ein Bild',async({page})=>{
  await start(page,{kstart:true});
  await page.waitForFunction(()=>window.rpOsmcBild);
  // Farbe [r,g,b] am Punkt (x, y) im 20×20-Raster (Bild in doppelter Auflösung)
  const px=(sym,x,y)=>page.evaluate(([s,x,y])=>{const b=rpOsmcBild(s),i=((y*2)*b.width+x*2)*4;return [b.width,b.height,...b.data.slice(i,i+3)]},[sym,x,y]);
  expect(await px('red:white:red_bar',10,10)).toEqual([40,40,0xd7,0x19,0x1c]);   // roter Balken
  expect(await px('red:white:red_bar',10,4)).toEqual([40,40,255,255,255]);       // weißer Grund
  expect(await px('green:white:green_triangle',10,14)).toEqual([40,40,0x2b,0x9a,0x3a]);
  expect(await px('red:white:red_stripe',4,10)).toEqual([40,40,255,255,255]);
  expect(await px('red:white:red_stripe',10,4)).toEqual([40,40,0xd7,0x19,0x1c]);
  expect(await px('blue:blue_round',10,10)).toEqual([40,40,0x1f,0x5f,0xd6]);
  // Text in Textfarbe (irgendwo blaue Pixel), leerer Vordergrund davor
  expect(await page.evaluate(()=>{const b=rpOsmcBild('blue:white::Q:blue');for(let i=0;i<b.data.length;i+=4)if(b.data[i]<60&&b.data[i+2]>180)return true;return false})).toBe(true);
  // Aus echten Daten (Bremen): Jakobsmuschel gelb auf Blau, Pfeil, Text auf schwarzem Grund
  expect(await px('blue:blue:shell_modern',3,3)).toEqual([40,40,0x1f,0x5f,0xd6]);
  expect(await page.evaluate(()=>{const b=rpOsmcBild('blue:blue:shell_modern');let n=0;for(let i=0;i<b.data.length;i+=4)if(b.data[i]>200&&b.data[i+1]>180&&b.data[i+2]<80)n++;return n>40})).toBe(true);
  expect(await px('yellow:white:yellow_pointer',6,10)).toEqual([40,40,0xf2,0xcf,0x00]);
  expect(await px('black:black::G:white',3,3)).toEqual([40,40,0x1a,0x1a,0x1a]);
  // Unsinn: trotzdem ein Bild (weißes Feld), sonst würde MapLibre warnen
  expect(await px('x',10,10)).toEqual([40,40,255,255,255]);
});
