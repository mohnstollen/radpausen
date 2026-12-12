// Routenplanung der Android-App (routing.js) mit nachgebildeter Brücke: „BRouter“ antwortet erst,
// wenn der Test __rpAntwort() aufruft – mit einer geraden Linie durch die Punkte oder einem Fehlertext.
const {test,expect}=require('@playwright/test');

function bruecke(o){
  const rp=window.__rp=Object.assign({installiert:true,calls:[],ergebnisse:{},offen:null},o);
  window.RadpausenAndroid={
    config:()=>JSON.stringify({version:'1.7',web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
    karten:()=>JSON.stringify({installiert:[],laden:[],fehler:[],frei:24e9}),
    laden:()=>'',abbrechen(){},loeschen(){},gpx:()=>'',wachHalten(){},extern(){},
    speichern:(n,t)=>rp.calls.push(['speichern',n,t]),
    routing:()=>JSON.stringify({installiert:rp.installiert}),
    route:j=>{const a=JSON.parse(j);rp.calls.push(['route',a]);rp.offen=a;return ''},
    routeErgebnis:id=>{const r=rp.ergebnisse[id]||'';delete rp.ergebnisse[id];return r},
    brouterOeffnen:()=>rp.calls.push(['brouterOeffnen']),
  };
  // GPX wie von BRouter: Kommentar mit Länge und Anstieg, Punkte alle ~50 m mit Höhe
  const gpxAus=pts=>{
    const R=6371000,rad=Math.PI/180,d=(a,b)=>2*R*Math.asin(Math.sqrt(Math.sin((b[0]-a[0])*rad/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((b[1]-a[1])*rad/2)**2));
    const tp=[];let len=0;
    for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],n=Math.max(1,Math.round(d(a,b)/50));len+=d(a,b);
      for(let k=i===1?0:1;k<=n;k++)tp.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- track-length = ${Math.round(len)} filtered ascend = 87 plain-ascend = 60 cost=1234 energy=1.2kwh time=30m 0s -->\n<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="BRouter-1.7.8" version="1.1">\n <trk>\n  <name>brouter_trekking_0</name>\n  <trkseg>\n${tp.map((p,i)=>`   <trkpt lon="${p[1].toFixed(6)}" lat="${p[0].toFixed(6)}"><ele>${300+i%20}</ele></trkpt>`).join('\n')}\n  </trkseg>\n </trk>\n</gpx>\n`;
  };
  window.__rpAntwort=(fehler,art)=>{const a=rp.offen;rp.offen=null;
    rp.ergebnisse[a.id]=JSON.stringify(fehler?{id:a.id,fehler,art:art||'brouter'}:{id:a.id,gpx:gpxAus(a.punkte)});
    window.rpRouteFertig(a.id)};
}

async function start(page,o={}){
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({path:require('path').join(__dirname,'fixtures','tile.png'),headers:{'access-control-allow-origin':'*'}}));
  await page.route('**/karten.json',r=>r.fulfill({path:require('path').join(__dirname,'fixtures','karten.json'),headers:{'content-type':'application/json'}}));
  await page.addInitScript(()=>{window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true')});
  await page.addInitScript(bruecke,o);
  await page.goto('/');
  await expect(page.locator('#planen')).toBeVisible();
  return errs;
}
const routen=page=>page.evaluate(()=>__rp.calls.filter(c=>c[0]==='route').map(c=>c[1]));
const letzte=async page=>{let r;await expect.poll(async()=>(r=await routen(page)).length).toBeGreaterThan(0);return r[r.length-1]};
/** Tippt auf die Karte an dieser Stelle (wartet die Doppeltipp-Pause ab) */
async function tippen(page,lat,lon){
  const box=await page.locator('#map').boundingBox();
  const pt=await page.evaluate(([a,b])=>{const p=map.latLngToContainerPoint([a,b]);return [p.x,p.y]},[lat,lon]);
  await page.mouse.click(box.x+pt[0],box.y+pt[1]);
  await page.waitForTimeout(350);
}
async function neueRoute(page,n){
  await expect.poll(async()=>(await routen(page)).length).toBe(n);
  return (await routen(page))[n-1];
}

test('Route planen: Profil und Schalter, Punkte setzen, übernehmen und wieder bearbeiten',async({page})=>{
  const errs=await start(page);
  await page.click('#planen2');
  const plan=page.locator('#plan');
  await expect(plan).toBeVisible();
  await expect(page.locator('#pinfo')).toContainText('Start');
  await expect(plan.getByRole('button',{name:'Trekking'})).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await expect(page.locator('#pinfo')).toContainText('Ziel');
  await tippen(page,49.5,10.98);
  let a=await neueRoute(page,1);
  expect(a.profil).toBe('trekking');
  expect(a.punkte.length).toBe(2);
  expect(a.punkte[0][0]).toBeCloseTo(49.5,3);expect(a.punkte[0][1]).toBeCloseTo(10.92,3);
  expect(a.optionen).toEqual({stick_to_cycleroutes:0,avoid_unsafe:0,consider_traffic:0,consider_elevation:1,consider_town:0,
    consider_noise:0,consider_forest:0,consider_river:0,allow_steps:1,allow_ferries:1});
  await expect(page.locator('#pinfo')).toContainText('berechnet');
  await expect(page.locator('#pok')).toBeDisabled();
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pinfo')).toContainText(/4,3 km · ↑ 87 Hm · Trekking/);
  await expect(page.locator('#pok')).toBeEnabled();
  await expect(page.locator('.leaflet-overlay-pane path:not(.ptreffer)')).toHaveCount(1);
  await expect(page.locator('.leaflet-overlay-pane path.ptreffer')).toHaveCount(1);

  // Rennrad mit wenig Verkehr
  await plan.getByRole('button',{name:'Rennrad'}).click();
  a=await neueRoute(page,2);
  expect(a.profil).toBe('fastbike');
  expect(a.optionen.consider_traffic).toBe(0.1);
  await page.locator('#popt summary').click();
  await page.getByLabel('Wenig Verkehr').check();
  a=await neueRoute(page,3);
  expect(a.optionen.consider_traffic).toBe(1);
  await expect(page.locator('#poptn')).toHaveText('· Wenig Verkehr, Wenig Höhenmeter');
  // Zurück zu Trekking: ausgeschilderten Radrouten folgen (schnell hintereinander → eine Berechnung)
  await plan.getByRole('button',{name:'Trekking'}).click();
  await page.getByLabel('Ausgeschilderten Radrouten folgen').check();
  a=await neueRoute(page,4);
  expect(a.profil).toBe('trekking');
  expect(a.optionen.stick_to_cycleroutes).toBe(1);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routing')))).toEqual(
    {profil:'trekking',an:{rennrad:{verkehr:true},trekking:{radrouten:true}},eigene:[],wahl:{rad:'trekking'}});
  await page.evaluate(()=>__rpAntwort());

  // Übernehmen: wird zur Tour mit Orten
  await page.click('#pok');
  await expect(plan).toBeHidden();
  await expect(page.locator('#title')).toHaveText('Trekking-Route 4,3 km');
  await expect(page.locator('#sum')).toContainText('87 Hm');
  await expect(page.locator('#pois li[data-i]').first()).toBeVisible();
  const tours=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.tours')));
  expect(tours.length).toBe(1);
  const routen=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routen')));
  expect(routen.length).toBe(1);
  const pl=routen[0];
  expect(pl).toEqual(expect.objectContaining({id:tours[0].id,name:'Trekking-Route 4,3 km',km:4.3,up:87,pr:'trekking',prl:'Trekking',k:'',
    p:[[expect.any(Number),expect.any(Number)],[expect.any(Number),expect.any(Number)]],an:expect.objectContaining({radrouten:true,hoehe:true})}));
  expect(pl.pts.length).toBeGreaterThan(50);
  // Klick auf Pixel genau: etwa 5 m Toleranz
  [[49.5,10.92],[49.5,10.98]].forEach((q,i)=>{expect(pl.p[i][0]).toBeCloseTo(q[0],3);expect(pl.p[i][1]).toBeCloseTo(q[1],3)});

  // Bearbeiten: Punkte wieder da, ein Zwischenziel dazu, gleiche Tour
  await page.click('nav button[data-v=list]');
  await page.click('#pbearb');
  await expect(plan).toBeVisible();
  await expect(page.locator('.wp')).toHaveText(['S','Z']);
  a=await neueRoute(page,5);
  expect(a.punkte.length).toBe(2);
  await page.evaluate(()=>__rpAntwort());
  await tippen(page,49.505,10.95);
  await expect(page.locator('.wp')).toHaveText(['S','1','Z']);
  a=await neueRoute(page,6);
  expect(a.punkte.length).toBe(3);
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pok');
  await expect(page.locator('#title')).toHaveText(/^Trekking-Route [\d,]+ km$/);
  await expect(page.locator('#title')).not.toHaveText('Trekking-Route 4,3 km');
  expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.tours')))).map(t=>t.id)).toEqual([tours[0].id]);
  expect(errs).toEqual([]);
});

test('Ohne BRouter: Hinweis zum Installieren, danach wird gerechnet',async({page})=>{
  const errs=await start(page,{installiert:false});
  await page.click('#planen');
  await expect(page.locator('#planen')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#pinfo')).toContainText('kostenlose App BRouter');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  await expect(page.locator('#pinfo')).toContainText('kostenlose App BRouter');
  expect(await routen(page)).toEqual([]);
  await page.getByRole('button',{name:'BRouter installieren'}).click();
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='brouterOeffnen').length)).toBe(1);
  // Zurück in der App, BRouter ist jetzt da
  await page.evaluate(()=>{__rp.installiert=true;rpWiederDa()});
  await neueRoute(page,1);
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pinfo')).toContainText('km');
  expect(errs).toEqual([]);
});

test('Fehler von BRouter verständlich, Rückgängig, Umkehren, Doppeltipp und Zurück-Taste',async({page})=>{
  const errs=await start(page);
  await page.click('#planen');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  // Doppeltipp zoomt nur, setzt keinen Punkt
  const box=await page.locator('#map').boundingBox();
  await page.mouse.dblclick(box.x+box.width/2,box.y+box.height/3);
  await page.waitForTimeout(400);
  await expect(page.locator('.wp')).toHaveCount(0);
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  await neueRoute(page,1);
  await page.evaluate(()=>__rpAntwort('datafile E10_N45.rd5 not found'));
  await expect(page.locator('#pinfo .fehler')).toContainText('Routingdaten für diese Gegend (Kachel E10_N45)');
  await expect(page.locator('#pok')).toBeDisabled();
  await page.getByRole('button',{name:'BRouter öffnen'}).click();
  expect(await page.evaluate(()=>__rp.calls.filter(c=>c[0]==='brouterOeffnen').length)).toBe(1);
  // Umkehren
  await page.click('#pumkehren');
  let a=await neueRoute(page,2);
  expect(a.punkte[0][1]).toBeCloseTo(10.98,3);
  await page.evaluate(()=>__rpAntwort('Profile gravel does not exists'));
  await expect(page.locator('#pinfo .fehler')).toContainText('fehlt in deiner BRouter-Version');
  await page.click('#pumkehren');
  await neueRoute(page,3);
  await page.evaluate(()=>__rpAntwort('operation killed by thread-priority-watchdog after 60 seconds'));
  await expect(page.locator('#pinfo .fehler')).toContainText('zu lange gedauert');
  await page.click('#pumkehren');
  await neueRoute(page,4);
  await page.evaluate(()=>__rpAntwort('to-position not mapped in existing datafile'));
  await expect(page.locator('#pinfo .fehler')).toContainText('Keine Route gefunden');
  // Rückgängig nimmt zuerst das letzte Umkehren zurück …
  await page.click('#pzurueck');
  a=await neueRoute(page,5);
  expect(a.punkte[0][1]).toBeCloseTo(10.92,3);
  await page.evaluate(()=>__rpAntwort());
  // … und Schritt für Schritt alles bis auf den Start
  for(let i=0;i<3;i++)await page.click('#pzurueck');
  await expect(page.locator('.wp')).toHaveText(['S']);
  await expect(page.locator('#pinfo')).toContainText('Ziel');
  const vorher=(await routen(page)).length;
  await tippen(page,49.49,10.97);
  await neueRoute(page,vorher+1);
  await page.evaluate(()=>__rpAntwort());
  // Punkt antippen → Popup; Zurück schließt erst das Popup, dann (mit Rückfrage) die Planung
  await page.locator('.wp').first().click();
  await expect(page.getByRole('button',{name:'Punkt entfernen',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>rpZurueck())).toBe(true);
  await expect(page.getByRole('button',{name:'Punkt entfernen',exact:true})).toBeHidden();
  page.once('dialog',d=>{expect(d.message()).toBe('Geplante Route verwerfen?');d.accept()});
  expect(await page.evaluate(()=>rpZurueck())).toBe(true);
  await expect(page.locator('#plan')).toBeHidden();
  expect(await page.evaluate(()=>rpZurueck())).toBe(false);
  expect(errs).toEqual([]);
});

test('Zwischenziele: Antippen der Route fügt an der passenden Stelle ein, daneben wird verlängert',async({page})=>{
  const errs=await start(page);
  await page.click('#planen');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  await neueRoute(page,1);
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pinfo')).toContainText('Zwischenziel einfügen');
  const laengen=a=>a.punkte.map(p=>+p[1].toFixed(2));
  // Zwischen S und Z (knapp neben der Linie zählt auch)
  await tippen(page,49.5003,10.95);
  let a=await neueRoute(page,2);
  expect(laengen(a)).toEqual([10.92,10.95,10.98]);
  await expect(page.locator('.wp')).toHaveText(['S','1','Z']);
  await page.evaluate(()=>__rpAntwort());
  // Zwischen 1 und Z
  await tippen(page,49.5,10.97);
  a=await neueRoute(page,3);
  expect(laengen(a)).toEqual([10.92,10.95,10.97,10.98]);
  await page.evaluate(()=>__rpAntwort());
  // Zwischen S und 1
  await tippen(page,49.5,10.93);
  a=await neueRoute(page,4);
  expect(laengen(a)).toEqual([10.92,10.93,10.95,10.97,10.98]);
  await expect(page.locator('.wp')).toHaveText(['S','1','2','3','Z']);
  await page.evaluate(()=>__rpAntwort());
  // Neben der Route: neues Ziel am Ende
  await tippen(page,49.52,10.96);
  a=await neueRoute(page,5);
  expect(a.punkte.length).toBe(6);
  expect(a.punkte[5][0]).toBeCloseTo(49.52,3);
  await page.evaluate(()=>__rpAntwort());
  // Doppeltipp auf die Route zoomt nur
  const z=await page.evaluate(()=>map.getZoom());
  const box=await page.locator('#map').boundingBox();
  const pt=await page.evaluate(()=>{const p=map.latLngToContainerPoint([49.5,10.96]);return [p.x,p.y]});
  await page.mouse.dblclick(box.x+pt[0],box.y+pt[1]);
  await page.waitForTimeout(400);
  expect(await page.evaluate(()=>map.getZoom())).toBe(z+1);
  expect((await routen(page)).length).toBe(5);
  // Rückgängig: erst das neue Ziel, dann das zuletzt eingefügte Zwischenziel
  await page.click('#pzurueck');
  a=await neueRoute(page,6);
  expect(laengen(a)).toEqual([10.92,10.93,10.95,10.97,10.98]);
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pzurueck');
  a=await neueRoute(page,7);
  expect(laengen(a)).toEqual([10.92,10.95,10.97,10.98]);
  expect(errs).toEqual([]);
});

test('Im Browser ohne App gibt es keine Routenplanung',async({page})=>{
  await page.addInitScript(()=>{window.RP_NO_SW=true});
  await page.goto('/');
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#planen, #planen2, #plan, #routen, nav button[data-v=routen]')).toHaveCount(0);
});

test('Ort als Zwischenziel und Tab „Routen“: Name, Notiz, öffnen, bearbeiten, löschen',async({page})=>{
  const errs=await start(page);
  page.on('dialog',d=>d.accept());
  await page.click('#planen2');
  await page.evaluate(()=>map.setView([49.5,10.94],12,{animate:false}));
  await tippen(page,49.5,10.90);
  await tippen(page,49.5,10.98);
  await neueRoute(page,1);
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pok');
  await expect(page.locator('#title')).toHaveText(/^Trekking-Route/);

  // Ort aus der Liste: im Popup „Als Zwischenziel“ → Planung mit dem Ort an der passenden Stelle
  await page.locator('#pois li[data-i]').filter({hasText:'Bäckerei Am Anger'}).click();
  await page.getByRole('button',{name:'➕ Als Zwischenziel'}).click();
  await expect(page.locator('#plan')).toBeVisible();
  let a=await neueRoute(page,2);
  const bk=await page.evaluate(()=>{const p=S.pois.find(p=>p.n==='Bäckerei Am Anger');return [p.lat,p.lon]});
  expect(a.punkte.length).toBe(3);
  expect(a.punkte[1]).toEqual(bk);
  await expect(page.locator('#pinfo')).toContainText('„Bäckerei Am Anger“ ist jetzt Zwischenziel');
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('.wp')).toHaveText(['S','1','Z']);
  await expect(page.locator('.wp').nth(1).locator('..')).toHaveAttribute('title','Zwischenziel 1 · Bäckerei Am Anger');
  await page.click('#pok');
  let r=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routen')));
  expect(r.length).toBe(1);
  expect(r[0].p[1]).toEqual([...bk.map(v=>Math.round(v*1e5)/1e5),'Bäckerei Am Anger']);

  // Zweite Route
  await page.click('#planen');
  await page.evaluate(()=>map.setView([49.5,10.94],12,{animate:false}));
  await tippen(page,49.51,10.92);
  await tippen(page,49.51,10.96);
  await neueRoute(page,3);
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pok');

  // Tab „Routen“: neueste zuerst, die aktuelle mit ▶
  await page.click('nav button[data-v=routen]');
  const li=page.locator('#rliste li');
  await expect(li).toHaveCount(2);
  await expect(li.first().locator('b')).toHaveText(/^▶ Trekking-Route/);
  await expect(li.nth(1)).toContainText(/\d,\d km · ↑ 87 Hm · 🚲 Trekking · \d+\.\d+\.\d{4}/);
  await li.nth(1).getByRole('button',{name:'📝 Name & Notiz'}).click();
  await page.fill('#pdlgN','Bäckerrunde');
  await page.fill('#pdlgK','Sonntags offen, Kuchen!');
  await page.click('#pdlg button[value=ok]');
  const bkr=li.filter({hasText:'Bäckerrunde'});
  await expect(bkr).toContainText('💬 Sonntags offen, Kuchen!');
  // Öffnen: wird zur Strecke, Notiz und Höhenprofil in der Zusammenfassung
  await bkr.locator('.r-auf').click();
  await expect(page.locator('#title')).toHaveText('Bäckerrunde');
  await expect(page.locator('#sum')).toContainText('💬 Sonntags offen, Kuchen!');
  await expect(page.locator('#hprof svg')).toBeVisible();
  // Bearbeiten aus der Liste: eigener Name bleibt
  await page.click('nav button[data-v=routen]');
  await bkr.getByRole('button',{name:'✏️ Bearbeiten'}).click();
  await expect(page.locator('#plan')).toBeVisible();
  await expect(page.locator('.wp')).toHaveText(['S','1','Z']);
  await neueRoute(page,4);
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pok');
  await expect(page.locator('#title')).toHaveText('Bäckerrunde');
  r=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routen')));
  expect(r.map(x=>[x.name,x.k])).toEqual([['Bäckerrunde','Sonntags offen, Kuchen!'],[expect.stringMatching(/^Trekking-Route/),'']]);
  // Löschen
  await page.click('nav button[data-v=routen]');
  await bkr.getByRole('button',{name:'Bäckerrunde löschen'}).click();
  await expect(li).toHaveCount(1);
  await page.click('nav button[data-v=list]');
  await expect(page.locator('#title')).toHaveText('Bäckerrunde');
  await expect(page.locator('#pbearb')).toHaveCount(0);
  // Bei einer Strecke ohne Plan kein „Als Zwischenziel“
  await page.locator('#pois li[data-i]').first().click();
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect(page.locator('.pzw')).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('Rundtour mit einem Tipp und Höhenprofil der geplanten Route',async({page})=>{
  const errs=await start(page);
  await page.click('#planen2');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await expect(page.locator('#prund')).toBeDisabled();
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  await neueRoute(page,1);
  await expect(page.locator('#pprofil')).toBeHidden();
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pprofil svg')).toBeVisible();
  await expect(page.locator('#pprofil .hp-fuss')).toContainText('4,3 km');
  // Antippen im Profil zeigt Kilometer, Höhe und die Stelle auf der Karte
  const box=await page.locator('#pprofil .hp-fl').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await expect(page.locator('#pprofil .hp-tip')).toHaveText(/^km 2,[12] · 3\d\d m$/);
  const q=await page.evaluate(()=>{const ll=hpPunkt.getLatLng();return [ll.lat,ll.lng]});
  expect(q[0]).toBeCloseTo(49.5,4);expect(q[1]).toBeCloseTo(10.95,2);

  // Rundtour: Ziel = Start, nur ein Marker dafür
  await page.click('#prund');
  let a=await neueRoute(page,2);
  expect(a.punkte.length).toBe(3);
  expect(a.punkte[2]).toEqual(a.punkte[0]);
  await expect(page.locator('#prund')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.wp')).toHaveText(['S','1']);
  await page.evaluate(()=>__rpAntwort());
  // Tippen neben die Route: neuer Punkt vor dem Ziel – bleibt eine Rundtour
  await tippen(page,49.51,10.95);
  a=await neueRoute(page,3);
  expect(a.punkte.length).toBe(4);
  expect(a.punkte[3]).toEqual(a.punkte[0]);
  expect(a.punkte[2][0]).toBeCloseTo(49.51,3);
  await expect(page.locator('.wp')).toHaveText(['S','1','2']);
  await page.evaluate(()=>__rpAntwort());
  // Start verschieben nimmt das Ziel mit
  const s=page.locator('.wp.s'),sb=await s.boundingBox();
  await page.mouse.move(sb.x+sb.width/2,sb.y+sb.height/2);
  await page.mouse.down();
  await page.mouse.move(sb.x+sb.width/2,sb.y+sb.height/2-40,{steps:5});
  await page.mouse.up();
  a=await neueRoute(page,4);
  expect(a.punkte[0][0]).toBeGreaterThan(49.501);
  expect(a.punkte[3]).toEqual(a.punkte[0]);
  await page.evaluate(()=>__rpAntwort());
  // Nochmal ↻: keine Rundtour mehr
  await page.click('#prund');
  a=await neueRoute(page,5);
  expect(a.punkte.length).toBe(3);
  await expect(page.locator('#prund')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('.wp')).toHaveText(['S','1','Z']);
  // Abbrechen entfernt die Markierung des Profils
  page.once('dialog',d=>d.accept());
  await page.click('#pabbr');
  expect(await page.evaluate(()=>hpPunkt)).toBeNull();
  expect(errs).toEqual([]);
});

test('Eigene Profile: aus Schaltern speichern, umbenennen, löschen und BRouter-Profildatei laden',async({page})=>{
  const errs=await start(page);
  await page.click('#planen2');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  await neueRoute(page,1);
  await page.locator('.pprof button[data-p=rennrad]').click();
  await neueRoute(page,2);
  await page.locator('#popt summary').click();
  await page.getByLabel('Wenig Verkehr').check();
  await neueRoute(page,3);
  // Als eigenes Profil speichern: übernimmt Grundlage und Schalter
  await page.click('#pneu');
  await expect(page.locator('#pdlgN')).toHaveValue('Rennrad (eigen)');
  await expect(page.locator('#pdlgK')).toBeHidden();
  await page.fill('#pdlgN','Feierabend');
  await page.click('#pdlg button[value=ok]');
  const an=page.locator('.pprof button[aria-pressed=true]');
  await expect(an).toHaveText('⭐ Feierabend');
  await page.getByLabel('Leise Strecke').check();
  let a=await neueRoute(page,4);
  expect(a.profil).toBe('fastbike');
  expect(a.optionen).toEqual(expect.objectContaining({consider_traffic:1,consider_noise:1}));
  // Rennrad selbst bleibt, wie es war
  await page.locator('.pprof button[data-p=rennrad]').click();
  a=await neueRoute(page,5);
  expect(a.optionen).toEqual(expect.objectContaining({consider_traffic:1,consider_noise:0}));
  await expect(page.locator('#pumben')).toBeHidden();
  await page.locator('.pprof button',{hasText:'Feierabend'}).click();
  await neueRoute(page,6);
  await page.click('#pumben');
  await page.fill('#pdlgN','Feierabendrunde');
  await page.keyboard.press('Enter'); // Eingabetaste speichert
  await expect(an).toHaveText('⭐ Feierabendrunde');
  page.once('dialog',d=>{expect(d.message()).toBe('Profil „Feierabendrunde“ löschen?');d.accept()});
  await page.click('#ploesch');
  await expect(an).toHaveText('🚴 Rennrad');
  await expect(page.locator('.pprof button')).toHaveCount(4);
  await neueRoute(page,7);

  // BRouter-Profildatei: Schalter aus den Kommentaren, Text geht als remoteProfile mit
  const brf='---context:global\nassign consider_hills = false # %consider_hills% | Avoid hills | boolean\nassign   use_paths   true   # %use_paths% | Prefer paths | boolean\nassign downhillcost 60\n---context:way\nassign costfactor 1\n---context:node\nassign initialcost 0\n';
  await page.setInputFiles('#pbrf',{name:'meinprofil.brf',mimeType:'text/plain',buffer:Buffer.from(brf)});
  await expect(page.locator('#pdlgN')).toHaveValue('meinprofil');
  await page.click('#pdlg button[value=ok]');
  a=await neueRoute(page,8);
  expect(a.profil).toBe('remote');
  expect(a.profilText).toBe(brf);
  expect(a.optionen).toEqual({consider_hills:0,use_paths:1});
  await expect(an).toHaveText('📄 meinprofil');
  await expect(page.getByLabel('Prefer paths')).toBeChecked();
  await expect(page.locator('#pneu')).toBeHidden();
  await page.evaluate(()=>__rpAntwort('syntax error in profile line 3'));
  await expect(page.locator('#pinfo .fehler')).toContainText('Die Profildatei „meinprofil“ passt nicht zu BRouter');
  // Keine Profildatei
  page.once('dialog',d=>{expect(d.message()).toContain('keine BRouter-Profildatei');d.accept()});
  await page.setInputFiles('#pbrf',{name:'x.brf',mimeType:'text/plain',buffer:Buffer.from('hallo')});
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('rp.routing')).eigene.map(x=>x.l))).toEqual(['meinprofil']);
  // Nach dem Neuladen noch da
  await page.reload();
  await page.click('#planen2');
  await expect(an).toHaveText('📄 meinprofil');
  expect(errs).toEqual([]);
});

test('Frühere Ablage der Pläne wird zu Routen',async({page})=>{
  await page.addInitScript(()=>{
    if(localStorage.getItem('rp.tours'))return;
    localStorage.setItem('rp.tours',JSON.stringify([{id:'talt',name:'Alte Runde',km:4.3,t:Date.UTC(2026,10,1),pts:[[4950000,1092000,300],[4950000,1095000,340],[4950000,1098000,310]]}]));
    localStorage.setItem('rp.plaene',JSON.stringify({talt:{p:[[49.5,10.92],[49.5,10.98]],pr:'mtb',an:{steil:true}},weg:{p:[[1,1],[2,2]],pr:'mtb'}}));
  });
  const errs=await start(page);
  expect(await page.evaluate(()=>localStorage.getItem('rp.plaene'))).toBeNull();
  await page.click('nav button[data-v=routen]');
  await expect(page.locator('#rliste li')).toHaveCount(1);
  await expect(page.locator('#rliste li')).toContainText('Alte Runde');
  await expect(page.locator('#rliste li')).toContainText('4,3 km · ↑ 40 Hm · 🚵 MTB · 1.11.2026');
  await page.getByRole('button',{name:'✏️ Bearbeiten'}).click();
  await expect(page.locator('.wp')).toHaveText(['S','Z']);
  await expect(page.locator('.pprof button[aria-pressed=true]')).toHaveText('🚵 MTB');
  const a=await neueRoute(page,1);
  expect(a.optionen.hills).toBe(1);
  expect(errs).toEqual([]);
});

test('Wandern: eigene Profile mit Wegschwierigkeit, Gehzeit, Modus folgt der Route',async({page})=>{
  const errs=await start(page);
  await page.click('#planen2');
  const plan=page.locator('#plan');
  await expect(plan.locator('.pprof button')).toHaveText(['🚴 Rennrad','🚲 Trekking','🪨 Gravel','🚵 MTB']);
  await plan.locator('#pmodus button[data-m=wandern]').click();
  await expect(plan.locator('#pmodus button')).toHaveText(['🚲 Rad','🥾 Zu Fuß']);
  await expect(plan.locator('#pmodus button[data-m=wandern]')).toHaveAttribute('aria-pressed','true');
  await expect(plan.locator('.pprof button')).toHaveText(['🥾 Wandern','⛰️ Bergwandern']);
  await expect(plan.locator('.pprof button[data-p=wandern]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('body')).toHaveAttribute('data-modus','wandern');
  await page.evaluate(()=>map.setView([49.5,10.95],13,{animate:false}));
  await tippen(page,49.5,10.92);
  await tippen(page,49.5,10.98);
  let a=await neueRoute(page,1);
  expect(a.profil).toBe('hiking-mountain');
  expect(a.optionen).toEqual({SAC_scale_limit:2,SAC_scale_preferred:1,hiking_routes_preference:1,path_preference:3,consider_elevation:0,
    consider_town:0,consider_noise:0,consider_forest:0,consider_river:0,iswet:0,allow_steps:1,allow_ferries:1});
  // Schalter: Bergwege bis T3 und ohne Vorrang für markierte Wege
  await page.click('#popt summary');
  await plan.getByLabel('Anspruchsvolle Bergwege erlauben (T3)').check();
  a=await neueRoute(page,2);
  expect(a.optionen.SAC_scale_limit).toBe(3);
  await plan.getByLabel('Markierten Wanderwegen folgen').uncheck();
  a=await neueRoute(page,3);
  expect(a.optionen.hiking_routes_preference).toBe(0.2);
  // Bergwandern
  await plan.locator('.pprof button[data-p=bergwandern]').click();
  a=await neueRoute(page,4);
  expect(a.optionen).toEqual({SAC_scale_limit:3,SAC_scale_preferred:2,path_preference:3,hiking_routes_preference:1,consider_elevation:0,iswet:0});
  await plan.getByLabel('Alpine Wege erlauben (T4, Trittsicherheit nötig)').check();
  a=await neueRoute(page,5);
  expect(a.optionen.SAC_scale_limit).toBe(4);
  await page.evaluate(()=>__rpAntwort());
  await expect(page.locator('#pinfo')).toContainText(/4,3 km · ↑ 87 Hm · Bergwandern · ca\. \d h \d\d min/);
  // Gewähltes Profil je Modus: Rad → Trekking, zurück → Bergwandern
  await plan.locator('#pmodus button[data-m=rad]').click();
  await expect(plan.locator('.pprof button[data-p=trekking]')).toHaveAttribute('aria-pressed','true');
  expect((await neueRoute(page,6)).profil).toBe('trekking');
  await plan.locator('#pmodus button[data-m=wandern]').click();
  await expect(plan.locator('.pprof button[data-p=bergwandern]')).toHaveAttribute('aria-pressed','true');
  expect((await neueRoute(page,7)).profil).toBe('hiking-mountain');
  await page.evaluate(()=>__rpAntwort());
  await page.click('#pok');
  await expect(page.locator('#title')).toHaveText('Bergwandern-Route 4,3 km');
  await expect(page.locator('#sum')).toContainText(/↑ 87 Hm · ↓ [\d.]+ Hm · ca\. \d h \d\d min Gehzeit \(4 km\/h\)/);
  await expect(page.locator('#sum')).not.toContainText('Fahrradladen');

  // Aufs Rad gewechselt: Öffnen oder Bearbeiten der Wanderroute schaltet wieder auf Wandern
  await page.click('#opts');
  await page.locator('#dlg .modus label').filter({hasText:'mit dem Rad'}).click();
  await page.click('#dlg .primary');
  await expect(page.locator('#sum')).toContainText('km/h');
  await expect(page.locator('#sum')).not.toContainText('Gehzeit');
  await page.click('nav button[data-v=routen]');
  await expect(page.locator('#rliste li')).toContainText('⛰️ Bergwandern');
  await page.locator('#rliste [data-a=bearb]').click();
  await expect(plan).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-modus','wandern');
  await expect(plan.locator('.pprof button[data-p=bergwandern]')).toHaveAttribute('aria-pressed','true');
  expect((await neueRoute(page,8)).optionen.SAC_scale_limit).toBe(4);
  expect(errs).toEqual([]);
});

test('Wandern: Profildatei gehört zum Modus, in dem sie geladen wurde',async({page})=>{
  await start(page);
  await page.click('#planen2');
  await page.locator('#pmodus button[data-m=wandern]').click();
  await page.click('#popt summary');
  const brf='---context:global\nassign iswet = false # %iswet% | Nasse Wege | boolean\n';
  await page.setInputFiles('#pbrf',{name:'meinwandern.brf',mimeType:'text/plain',buffer:Buffer.from(brf)});
  await page.click('#pdlg .primary');
  await expect(page.locator('.pprof button')).toHaveText(['🥾 Wandern','⛰️ Bergwandern','📄 meinwandern']);
  await page.locator('#pmodus button[data-m=rad]').click();
  await expect(page.locator('.pprof button')).toHaveText(['🚴 Rennrad','🚲 Trekking','🪨 Gravel','🚵 MTB']);
});
