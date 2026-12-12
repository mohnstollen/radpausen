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
    {profil:'trekking',an:{rennrad:{verkehr:true},trekking:{radrouten:true}}});
  await page.evaluate(()=>__rpAntwort());

  // Übernehmen: wird zur Tour mit Orten
  await page.click('#pok');
  await expect(plan).toBeHidden();
  await expect(page.locator('#title')).toHaveText('Trekking-Route 4,3 km');
  await expect(page.locator('#sum')).toContainText('87 Hm');
  await expect(page.locator('#pois li[data-i]').first()).toBeVisible();
  const tours=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.tours')));
  expect(tours.length).toBe(1);
  const plaene=await page.evaluate(()=>JSON.parse(localStorage.getItem('rp.plaene')));
  const pl=plaene[tours[0].id];
  expect(pl).toEqual({p:[[expect.any(Number),expect.any(Number)],[expect.any(Number),expect.any(Number)]],pr:'trekking',an:expect.objectContaining({radrouten:true,hoehe:true})});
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
  await expect(page.locator('#planen, #planen2, #plan')).toHaveCount(0);
});
