// Kartenstil aus karten.js mit echten Kacheln von Planetiler – nur im Workflow „Offline-Karten“
// (Probelauf auf Entwicklungs-Branches). KARTE_ECHT zeigt auf einen Ordner mit karten.json und den
// Kacheln der ersten Region unter kacheln/<z>/<x>/<y>.mvt (pmtiles.convert.pmtiles_to_dir).
const {test,expect}=require('@playwright/test');
const path=require('path'),fs=require('fs'),zlib=require('zlib');
const DIR=process.env.KARTE_ECHT;

// Ein Punkt sicher in der Region (die Mitte des Rechtecks liegt bei Bremen in Niedersachsen):
// Schwerpunkt der Eckpunkte des größten Teils, sonst der nächste Rasterpunkt im Umriss
function innen(r){
  const drin=([x,y],ring)=>{let c=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [xi,yi]=ring[i],[xj,yj]=ring[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)c=!c}return c};
  const inRegion=p=>r.poly.some(([aussen,...loecher])=>drin(p,aussen)&&!loecher.some(l=>drin(p,l)));
  const gross=r.poly.reduce((a,b)=>b[0].length>a[0].length?b:a)[0];
  const sp=[0,1].map(i=>gross.reduce((t,p)=>t+p[i],0)/gross.length);
  let best=inRegion(sp)?sp:null;
  if(!best){
    const [w,s,e,n]=r.bbox;let d=Infinity;
    for(let i=0;i<=40;i++)for(let j=0;j<=40;j++){const p=[w+(e-w)*i/40,s+(n-s)*j/40],dd=(p[0]-sp[0])**2+(p[1]-sp[1])**2;
      if(dd<d&&inRegion(p)){d=dd;best=p}}
  }
  return [best[1],best[0]];
}

test.use({launchOptions:{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}});
test.skip(!DIR,'nur mit KARTE_ECHT (Workflow „Offline-Karten“)');

test('Echte Offline-Karte: Stil ohne Fehler, Straßen, Wasser und Orte gezeichnet',async({page})=>{
  test.setTimeout(120000);
  const k=JSON.parse(fs.readFileSync(path.join(DIR,'karten.json'),'utf8')),r=k.regionen[0];
  // Warnungen von MapLibre (z. B. Ausdrücke, die mit echten Daten nicht passen) zählen als Fehler;
  // nicht die absichtlich abgebrochenen OSM-Rasterkacheln und Leistungshinweise des Software-Renderers
  const warn=[];page.on('console',m=>{
    if(/^(warning|error)$/.test(m.type())&&!/Failed to load resource|GL Driver Message/.test(m.text())||/Offline-Karte/.test(m.text()))warn.push(m.text());
  });
  await page.route('https://tile.openstreetmap.org/**',rt=>rt.abort());
  await page.context().route('**/karte/**',rt=>{
    const m=new URL(rt.request().url()).pathname.match(/\/karte\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
    const f=m&&path.join(DIR,'kacheln',m[1],m[2],m[3]+'.mvt');
    let b=f&&fs.existsSync(f)?fs.readFileSync(f):Buffer.alloc(0);
    if(b[0]===0x1f&&b[1]===0x8b)b=zlib.gunzipSync(b);
    return rt.fulfill({body:b,headers:{'content-type':'application/x-protobuf'}});
  });
  await page.addInitScript(r=>{
    window.RP_NO_SW=true;localStorage.setItem('rp.kstart','true');
    const {url,sha256,...meta}=r;
    window.RadpausenAndroid={config:()=>JSON.stringify({web:location.origin+'/',kacheln:'/karte/{z}/{x}/{y}.pbf'}),
      karten:()=>JSON.stringify({installiert:[Object.assign(meta,{v:'x'})],laden:[],fehler:[],frei:1e10}),
      gpx:()=>'',wachHalten(){},laden:()=>'',abbrechen(){},loeschen(){},speichern(){},extern(){}};
  },r);
  await page.goto('/');
  await page.evaluate(()=>{setView('map')});
  await expect(page.locator('.leaflet-gl-layer canvas')).toHaveCount(1);
  const mitte=innen(r);
  const gefunden=new Set();
  for(const z of [9,12,14,16]){
    await page.evaluate(([c,z])=>map.setView(c,z,{animate:false}),[mitte,z]);
    await page.waitForTimeout(500);
    await expect.poll(()=>page.evaluate(()=>rpKarte().loaded()&&rpKarte().areTilesLoaded()&&!rpKarte().isMoving()),{timeout:30000}).toBe(true);
    await page.waitForTimeout(1500);  // Beschriftungen kommen nach den Flächen
    for(const id of await page.evaluate(()=>rpKarte().queryRenderedFeatures().map(f=>f.layer.id)))gefunden.add(id);
    await page.screenshot({path:test.info().outputPath(`karte-z${z}.png`)});
  }
  // Zu Fuß: Wanderwege mit Wegzeichen (scripts/Routen.java) statt Radrouten
  await page.evaluate(()=>{modusSetzen('wandern');setView('map')}); // ohne Strecke schaltet render() sonst auf die Liste
  for(const z of [12,15]){
    await page.evaluate(([c,z])=>map.setView(c,z,{animate:false}),[mitte,z]);
    await page.waitForTimeout(500);
    await expect.poll(()=>page.evaluate(()=>rpKarte().loaded()&&rpKarte().areTilesLoaded()&&!rpKarte().isMoving()),{timeout:30000}).toBe(true);
    await page.waitForTimeout(1500);
    for(const id of await page.evaluate(()=>rpKarte().queryRenderedFeatures().map(f=>f.layer.id)))gefunden.add('zu Fuß: '+id);
    await page.screenshot({path:test.info().outputPath(`wandern-z${z}.png`)});
  }
  console.log('Mitte:',mitte.join(', '),'– gezeichnete Ebenen:',[...gefunden].sort().join(', '));
  if(warn.length)console.log('Warnungen:\n'+[...new Set(warn)].join('\n'));
  expect([...gefunden]).toEqual(expect.arrayContaining(['land','wasser','strasse','strasse-rand','gebaeude','strassen-name','radroute']));
  expect(warn).toEqual([]);
});
