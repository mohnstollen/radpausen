// Offline-Karten der Android-App (android/): Download-Dialog, Regionsvorschlag beim ersten Start,
// Hinweis auf fehlende Karten entlang der Strecke und die Vektorkarte selbst (MapLibre GL als
// Leaflet-Ebene, Kacheln liefert die App unter /karte/{z}/{x}/{y}.pbf aus den PMTiles-Dateien).
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html und
// android/app/…/Bruecke.kt). Nutzt die Helfer aus index.html: $, esc, LS, S, map, APP, getMeta,
// cacheOpen, getTile, fmtDate.
//
// Die Kacheln enthalten neben dem OpenMapTiles-Schema die markierten Routen (scripts/Routen.java):
// Ebene radroute (rang 1–4, ref, name, mtb) und wanderroute (rang, ref, name, osmc = Wegzeichen).
// Gezeigt werden mit dem Rad die Radrouten, zu Fuß die Wanderwege mit ihren Wegzeichen.
//
// Kartenverzeichnis karten.json (erzeugt von scripts/build_karten.py):
//   {v, url, regionen:[{id, name, pfad:[…], datei, bytes, sha256, bbox:[W,S,O,N], poly:MultiPolygon}]}
'use strict';
(()=>{
const A=window.RadpausenAndroid;
const KATALOG=APP.web+'karten.json',KCACHE='rp-karten';
const NOCH_KEINE='Auf dem Server liegen noch keine Offline-Karten – der Kartenbau ist noch nicht gelaufen. Bitte später noch einmal schauen.';
let K=null,kFehlt=false,Z={installiert:[],laden:[],fehler:[],frei:0},Zs='',poll=null,gl=null,instSig='';

/* ---------- Zustand und Verzeichnis ---------- */
function zustand(){
  let s='';try{s=A.karten()}catch{}
  if(s&&s!==Zs){Zs=s;try{Z=JSON.parse(s)}catch{}return true}
  return false;
}
async function katalog(neu){
  if(K&&!neu)return K;
  let c=null;try{c=await caches.open(KCACHE)}catch{}
  try{
    const r=await fetch(KATALOG,{cache:'no-cache'});
    kFehlt=r.status===404; // Seite erreichbar, aber noch kein Kartenstand veröffentlicht
    if(r.ok){const k=await r.clone().json();if(c)await c.put(KATALOG,r);return K=k}
  }catch{}
  try{const hit=c&&await c.match(KATALOG);if(hit)return K=await hit.json()}catch{}
  return K;
}
const reg=id=>K?.regionen.find(r=>r.id===id);
const inst=id=>Z.installiert.find(r=>r.id===id);
const ladend=id=>Z.laden.find(r=>r.id===id);
const fehler=id=>Z.fehler.find(r=>r.id===id);
const mb=b=>b>=1e9?(b/2**30).toLocaleString('de-DE',{maximumFractionDigits:1})+' GB':Math.max(1,Math.round(b/2**20))+' MB';

/* ---------- Geometrie: Punkt in Region (poly = MultiPolygon, Koordinaten [lon, lat]) ---------- */
function imRing(x,y,r){let a=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const[xi,yi]=r[i],[xj,yj]=r[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)a=!a}return a}
function drin(r,lat,lon){
  const b=r.bbox;if(b&&(lon<b[0]||lon>b[2]||lat<b[1]||lat>b[3]))return false;
  return (r.poly||[]).some(p=>imRing(lon,lat,p[0])&&!p.slice(1).some(h=>imRing(lon,lat,h)));
}
const flaeche=r=>r.bbox?(r.bbox[2]-r.bbox[0])*(r.bbox[3]-r.bbox[1]):1e9;
// Kleinste Region am Punkt (Berlin liegt z. B. auch in „Brandenburg (mit Berlin)“)
function regionBei(lat,lon){return (K?.regionen||[]).filter(r=>drin(r,lat,lon)).sort((a,b)=>flaeche(a)-flaeche(b))[0]||null}
// Regionen, durch die die Strecke führt (Punkte etwa alle 500 m)
const streckenMemo=new Map();
function regionenDerStrecke(t){
  if(!K||!t)return [];
  const key=t.id+'|'+K.v+'|'+t.pts.length;
  if(!streckenMemo.has(key))streckenMemo.set(key,regionenSuchen(t));
  return streckenMemo.get(key);
}
function regionenSuchen(t){
  const out=new Map();let last=-1;
  t.pts.forEach((p,i)=>{
    if(i&&i<t.pts.length-1&&t.cum[i]-last<0.5)return;last=t.cum[i];
    if([...out.values()].some(r=>drin(r,p[0],p[1])))return;
    const r=regionBei(p[0],p[1]);if(r)out.set(r.id,r);
  });
  return [...out.values()];
}

/* ---------- Laden, abbrechen, löschen ---------- */
function laden(id){
  const r=reg(id);if(!r)return;
  const err=A.laden(JSON.stringify({id:r.id,name:r.name,pfad:r.pfad,v:K.v,url:K.url+r.datei,bytes:r.bytes,sha256:r.sha256,bbox:r.bbox,poly:r.poly}),!!LS.get('kwlan',false));
  if(err){alert(err);return}
  aktualisieren();orteVorladen([r]);
}
function loeschen(id){
  const r=inst(id)||reg(id);
  if(!confirm(`Offline-Karte „${r?.name||id}“ löschen?`))return;
  A.loeschen(id);aktualisieren();
}

// Nach jeder Änderung: Dialog, Hinweis an der Strecke und Karte auf den neuen Stand bringen
function aktualisieren(){
  const neu=zustand();
  if(Z.laden.length&&!poll)poll=setInterval(aktualisieren,1000);
  if(!Z.laden.length&&poll&&!$('#dlgK')?.open){clearInterval(poll);poll=null}
  if(!neu)return;
  if($('#dlgK')?.open)dialogZeilen();
  if($('#dlgStart')?.open)startZeile();
  hinweis();einstellungen();
  const sig=Z.installiert.map(r=>r.id+'@'+r.v).join();
  if(sig!==instSig){instSig=sig;karteAnzeigen()}
}
window.rpKartenGeaendert=()=>{const vorher=new Set(Z.installiert.map(r=>r.id));aktualisieren();
  const neu=Z.installiert.filter(r=>!vorher.has(r.id));if(neu.length)orteVorladen(neu)};

/* ---------- Ortsdaten (Bäcker, Wasser …) der Region gleich mit speichern ---------- */
let vorladen=Promise.resolve();
function orteVorladen(regs){
  vorladen=vorladen.then(async()=>{
    const meta=S.meta||(S.meta=await getMeta());if(!meta)return;
    const c=await cacheOpen();if(!c)return;
    const have=new Set(meta.tiles),cell=meta.cell||0.1,keys=new Set();
    for(const r of regs){
      const b=r.bbox;if(!b)continue;
      for(let y=Math.floor(b[1]/cell);y<=Math.floor(b[3]/cell);y++)for(let x=Math.floor(b[0]/cell);x<=Math.floor(b[2]/cell);x++){
        const k=y+'_'+x;if(!have.has(k)||keys.has(k))continue;
        const s=y*cell,w=x*cell,n=s+cell,o=w+cell;
        const ecken=[[s,w],[s,o],[n,w],[n,o],[s+cell/2,w+cell/2]].some(([la,lo])=>drin(r,la,lo));
        const punkt=ecken||(r.poly||[]).some(p=>p[0].some(([lo,la])=>lo>=w&&lo<=o&&la>=s&&la<=n));
        if(punkt)keys.add(k);
      }
    }
    const fehlt=[];
    for(const k of keys){try{if(!await c.match(new URL(DATA+'t/'+k+'.json',location.href).href))fehlt.push(k)}catch{}}
    await Promise.all(Array.from({length:4},async()=>{while(fehlt.length){const k=fehlt.shift();try{await getTile(c,k)}catch{}}}));
  }).catch(()=>{});
  return vorladen;
}

/* ---------- Oberfläche ---------- */
document.head.insertAdjacentHTML('beforeend',`<style>
#dlgK form,#dlgStart form{padding-bottom:12px}
.khead{display:flex;align-items:center;justify-content:space-between;gap:8px}
.khead h2{margin:0}
.kx{background:none;border:0;font-size:20px;padding:4px 8px;color:var(--mut)}
ul.kl{list-style:none;margin:0;padding:0}
li.kr{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}
li.kr .kt{flex:1;min-width:0}
li.kr .kt b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
li.kr .kt span{display:block;color:var(--mut);font-size:13px}
li.kr .kt .bad{color:var(--bad)}
li.kr progress{width:100%;height:6px;margin-top:4px;accent-color:var(--acc)}
li.kr button{flex:none;white-space:nowrap}
.kok{color:var(--ok);font-weight:600;font-size:13px;white-space:nowrap}
#kbaum details{border-bottom:1px solid var(--line)}
#kbaum details details{margin-left:12px;border-bottom:0;border-top:1px solid var(--line)}
#kbaum summary{padding:9px 0;cursor:pointer;font-weight:600}
#kbaum summary span{font-weight:400;color:var(--mut);font-size:13px}
#kbaum ul.kl{margin-left:12px}
#kbaum ul.kl li.kr:last-child{border-bottom:0}
.kvor{background:var(--chip);border-radius:10px;padding:2px 10px;margin:8px 0}
.kvor h4{margin:8px 0 0;font-size:13px;color:var(--mut);font-weight:600}
.kvor li.kr:last-child{border-bottom:0}
.kvor .ghost{background:var(--card)}
#dlgStart button[data-a=laden]{background:var(--acc);color:var(--acc-fg);font-weight:600}
.kw{display:flex;gap:8px;align-items:center;margin:12px 0 4px;font-size:14px}
#knote:not([hidden]){display:flex;gap:10px;align-items:center}
#knote div{flex:1;min-width:0}
.leaflet-gl-layer{z-index:2}
</style>`);

document.body.insertAdjacentHTML('beforeend',`
<dialog id="dlgK" aria-labelledby="kTitel"><form method="dialog">
  <div class="khead"><h2 id="kTitel">Offline-Karten</h2><button class="kx" value="x" aria-label="Schließen">✕</button></div>
  <p class="small mut" id="kspeicher" style="margin:4px 0 0"></p>
  <div id="kvor"></div>
  <h3 id="kinstT">Auf dem Gerät</h3><ul class="kl" id="kinst"></ul>
  <h3>Alle Regionen</h3><div id="kbaum"><p class="mut small">Lade Verzeichnis …</p></div>
  <label class="kw"><input type="checkbox" id="kwlan"> Nur über WLAN herunterladen</label>
  <p class="small mut" id="kquelle" style="margin:4px 0 0"></p>
  <div class="dlg-foot"><button class="primary" value="ok">Fertig</button></div>
</form></dialog>
<dialog id="dlgStart" aria-labelledby="sTitel"><form method="dialog">
  <h2 id="sTitel">Willkommen bei Radpausen</h2>
  <p>Damit die Karte auch ohne Netz funktioniert, lade die Region herunter, in der du fährst.</p>
  <div id="sinhalt" class="kvor"><p class="mut">📍 Standort wird ermittelt …</p></div>
  <p class="small mut">Weitere Regionen findest du jederzeit unter ⚙️ Einstellungen → Offline-Karten.</p>
  <div class="dlg-foot" style="gap:8px"><button type="button" class="ghost" id="salle">Andere Region</button><button class="primary" value="spaeter">Später</button></div>
</form></dialog>`);
$('#tour').insertBefore(Object.assign(document.createElement('div'),{id:'knote',className:'card small',hidden:true}),$('#status'));

// Eine Zeile je Region: Name, Größe/Fortschritt, Knopf
function zeileInnen(id,unter){
  const r=reg(id)||inst(id)||{id,name:id},i=inst(id),l=ladend(id),f=fehler(id);
  const bytes=reg(id)?.bytes||i?.bytes||0,alt=i&&K&&reg(id)&&i.v!==K.v;
  let sub=unter??(r.pfad||[]).slice(1).join(' · '),knopf,extra='';
  if(l){
    const p=l.gesamt?Math.round(l.bytes/l.gesamt*100):0;
    sub=`${mb(l.bytes)} von ${mb(l.gesamt||bytes)} · ${esc(l.status)}`;
    extra=`<progress max="100" value="${p}" aria-label="Fortschritt ${p} %"></progress>`;
    knopf=`<button type="button" class="ghost" data-a="abbrechen" aria-label="${esc(r.name)}: Download abbrechen">✕</button>`;
  }else if(i){
    sub=[sub,`${mb(i.bytes)} · Stand ${fmtDate(i.v)}`].filter(Boolean).join(' · ');
    knopf=(alt?`<button type="button" class="ghost" data-a="laden">Aktualisieren${bytes?' · '+mb(bytes):''}</button>`:'<span class="kok">✓ offline</span>')
      +`<button type="button" class="ghost" data-a="loeschen" aria-label="${esc(r.name)} löschen">🗑</button>`;
  }else{
    knopf=reg(id)?`<button type="button" class="ghost" data-a="laden" aria-label="${esc(r.name)} herunterladen, ${mb(bytes)}">⬇ ${mb(bytes)}</button>`:'';
  }
  if(f&&!l)extra+=`<span class="bad">${esc(f.text)}</span>`;
  return `<div class="kt"><b>${esc(r.name)}</b>${sub?`<span>${sub}</span>`:''}${extra}</div>${knopf}`;
}
const zeile=(id,unter)=>`<li class="kr" data-id="${esc(id)}"${unter!=null?` data-unter="${esc(unter)}"`:''}>${zeileInnen(id,unter)}</li>`;
function zeilenErneuern(root){for(const li of root.querySelectorAll('li.kr'))li.innerHTML=zeileInnen(li.dataset.id,li.dataset.unter)}
function klick(e){
  const b=e.target.closest('button[data-a]');if(!b)return;
  const id=b.closest('li.kr').dataset.id;
  if(b.dataset.a==='laden')laden(id);else if(b.dataset.a==='abbrechen'){A.abbrechen(id);aktualisieren()}else if(b.dataset.a==='loeschen')loeschen(id);
}
$('#dlgK').addEventListener('click',klick);
$('#dlgStart').addEventListener('click',klick);
$('#kwlan').onchange=e=>LS.set('kwlan',e.target.checked);

function baum(){
  if(!K){$('#kbaum').innerHTML=`<p class="mut small">${kFehlt?NOCH_KEINE:'Das Kartenverzeichnis ist gerade nicht erreichbar (ohne Netz?).'}</p>`;return}
  const wurzel={k:new Map(),r:[]};
  for(const r of K.regionen){let n=wurzel;for(const p of r.pfad||[]){if(!n.k.has(p))n.k.set(p,{k:new Map(),r:[]});n=n.k.get(p)}n.r.push(r)}
  const zahl=n=>n.r.length+[...n.k.values()].reduce((a,c)=>a+zahl(c),0);
  const html=(n,tiefe)=>{
    const rs=n.r.slice().sort((a,b)=>a.name.localeCompare(b.name,'de'));
    const gruppen=[...n.k.entries()].sort((a,b)=>a[0].localeCompare(b[0],'de'));
    return (rs.length?`<ul class="kl">${rs.map(r=>zeile(r.id,'')).join('')}</ul>`:'')+gruppen.map(([name,c])=>
      `<details${tiefe===0&&gruppen.length===1?' open':''}><summary>${esc(name)} <span>${zahl(c)} ${zahl(c)===1?'Region':'Regionen'}</span></summary>${html(c,tiefe+1)}</details>`).join('');
  };
  $('#kbaum').innerHTML=html(wurzel,0);
}
function vorschlaege(){
  const teile=[],pos=LS.get('kpos',null),hier=pos&&regionBei(pos[0],pos[1]),strecke=regionenDerStrecke(S.track);
  if(hier)teile.push(`<h4>📍 In deiner Nähe</h4><ul class="kl">${zeile(hier.id)}</ul>`);
  const s=strecke.filter(r=>r.id!==hier?.id||strecke.length>1);
  if(s.length)teile.push(`<h4>🚲 Für „${esc(S.track.name)}“</h4><ul class="kl">${s.map(r=>zeile(r.id)).join('')}</ul>`);
  $('#kvor').className=teile.length?'kvor':'';
  $('#kvor').innerHTML=teile.join('');
}
function dialogZeilen(){
  const belegt=Z.installiert.reduce((a,r)=>a+r.bytes,0);
  $('#kspeicher').textContent=`${Z.installiert.length?`Belegt ${mb(belegt)} · `:''}frei ${mb(Z.frei||0)}`;
  const ids=[...new Set([...Z.installiert.map(r=>r.id),...Z.laden.map(r=>r.id),...Z.fehler.map(r=>r.id)])];
  $('#kinstT').hidden=$('#kinst').hidden=!ids.length;
  $('#kinst').innerHTML=ids.map(id=>zeile(id)).join('');
  zeilenErneuern($('#kvor'));zeilenErneuern($('#kbaum'));
}
async function dialogOeffnen(){
  zustand();
  const d=$('#dlgK');$('#kwlan').checked=!!LS.get('kwlan',false);
  if(!d.open)d.showModal();
  if(!poll)poll=setInterval(aktualisieren,1000);
  vorschlaege();dialogZeilen();
  await katalog(true);
  $('#kquelle').innerHTML=K?`Karten: © OpenMapTiles © OpenStreetMap-Mitwirkende · Stand ${esc(fmtDate(K.v))}`:'';
  baum();vorschlaege();dialogZeilen();
  // Standort für „In deiner Nähe“ nur, wenn die Berechtigung schon erteilt ist
  try{if((await navigator.permissions.query({name:'geolocation'})).state==='granted')standort().then(p=>{if(p&&d.open){vorschlaege();dialogZeilen()}})}catch{}
}
$('#dlgK').addEventListener('close',()=>{if(!Z.laden.length&&poll){clearInterval(poll);poll=null}});
window.rpKartenDialog=dialogOeffnen;

function standort(){
  return new Promise(res=>{
    if(!('geolocation' in navigator))return res(null);
    navigator.geolocation.getCurrentPosition(p=>{const q=[p.coords.latitude,p.coords.longitude];LS.set('kpos',q);res(q)},()=>res(null),{enableHighAccuracy:false,timeout:20000,maximumAge:6e5});
  });
}

/* ---------- Beim ersten Start: Region am Standort anbieten (wie OsmAnd) ---------- */
let startRegion=null;
function startZeile(){
  const el=$('#sinhalt');
  if(startRegion){el.innerHTML=`<h4>📍 Du bist in ${esc(startRegion.name)}</h4><ul class="kl">${zeile(startRegion.id)}</ul>`;return}
}
async function ersterStart(){
  if(LS.get('kstart',false)||Z.installiert.length||Z.laden.length)return;
  const d=$('#dlgStart');d.showModal();
  const [k,p]=await Promise.all([katalog(),standort()]);
  if(!k){$('#sinhalt').innerHTML=`<p>${kFehlt?NOCH_KEINE+' Sobald es welche gibt, bietet die App sie beim Start an.':'Das Kartenverzeichnis ist gerade nicht erreichbar. Mit Internet wird es beim nächsten Start wieder angeboten.'}</p>`;return}
  // Einmal angeboten reicht – gleich merken, nicht erst beim Schließen (die App kann vorher enden)
  LS.set('kstart',true);
  startRegion=p&&regionBei(p[0],p[1]);
  if(startRegion)startZeile();
  else $('#sinhalt').innerHTML=p?'<p>Für deinen Standort gibt es keine Offline-Karte. Wähle eine Region aus der Liste.</p>':'<p>Der Standort ist nicht verfügbar. Wähle deine Region aus der Liste.</p>';
}
$('#salle').onclick=()=>{$('#dlgStart').close();dialogOeffnen()};

/* ---------- Strecke: fehlt die Offline-Karte? ---------- */
function hinweis(){
  const el=$('#knote'),t=S.track;
  const fehlt=t&&K?regionenDerStrecke(t).filter(r=>!inst(r.id)||ladend(r.id)):[];
  if(!fehlt.length){el.hidden=true;return}
  const l=fehlt.filter(r=>ladend(r.id)),offen=fehlt.filter(r=>!ladend(r.id));
  el.hidden=false;
  el.innerHTML=`<div>🗺️ ${offen.length?`Offline-Karte fehlt für ${offen.map(r=>`<b>${esc(r.name)}</b> (${mb(r.bytes)})`).join(', ')}.`:''}${l.length?` Wird geladen: ${l.map(r=>esc(r.name)).join(', ')} …`:''}</div>${offen.length?'<button type="button" class="ghost" id="knoteb">Laden</button>':''}`;
  $('#knoteb')?.addEventListener('click',()=>{for(const r of offen)laden(r.id)});
}
// routing.js hängt sich ebenfalls hier an – deshalb weiterreichen
const nachRender=window.rpNachRender;
window.rpNachRender=()=>{nachRender?.();hinweis()};

/* ---------- Einstellungen: Abschnitt „Offline-Karten“ ---------- */
function einstellungen(){
  $('#ksec').hidden=false;
  $('#kroute').checked=routenAn();
  const n=Z.installiert.length,b=Z.installiert.reduce((a,r)=>a+r.bytes,0);
  $('#kinfo').textContent=n?`${n} ${n===1?'Region':'Regionen'} gespeichert (${mb(b)}): ${Z.installiert.map(r=>r.name).join(', ')}.${Z.laden.length?` ${Z.laden.length} wird geladen.`:''}`
    :Z.laden.length?'Karte wird geladen …':'Noch keine Offline-Karte. Ohne Netz bleibt die Karte sonst leer.';
}
$('#kinfo').insertAdjacentHTML('afterend','<label class="small" style="display:flex;gap:8px;align-items:center;margin:0 0 8px"><input type="checkbox" id="kroute" style="accent-color:var(--acc);width:18px;height:18px;flex:none"> Markierte Routen auf der Karte: mit dem Rad Radrouten, zu Fuß Wanderwege mit Wegzeichen</label>');
$('#kroute').onchange=e=>{LS.set('kroute',e.target.checked);routenZeigen()};
$('#kopen').onclick=()=>{$('#dlg').close();dialogOeffnen()};
// „Gespeicherte Ortsdaten löschen“: die Orte der Offline-Regionen danach neu holen
$('#purge').addEventListener('click',()=>setTimeout(()=>orteVorladen(Z.installiert),500));

/* ---------- Vektorkarte ---------- */
let skripte=null;
function skripteLaden(){
  const lade=(tag,attrs)=>new Promise((ok,fail)=>{const e=Object.assign(document.createElement(tag),attrs);e.onload=ok;e.onerror=fail;document.head.append(e)});
  return skripte||(skripte=lade('link',{rel:'stylesheet',href:'vendor/maplibre/maplibre-gl.css'})
    .then(()=>lade('script',{src:'vendor/maplibre/maplibre-gl.js'}))
    .then(()=>lade('script',{src:'vendor/maplibre/leaflet-maplibre-gl.js'})));
}
let anzeige=Promise.resolve();
function karteAnzeigen(){
  anzeige=anzeige.then(async()=>{
    if(!Z.installiert.length){if(gl){map.removeLayer(gl);gl=null}return}
    await skripteLaden();
    const st=stil(Z.installiert);
    if(gl){gl.getMaplibreMap().setStyle(st,{diff:false});return}
    gl=L.maplibreGL({style:st,interactive:false});
    gl.addTo(map);
    const m=gl.getMaplibreMap();
    m.on('error',e=>console.warn('Offline-Karte:',e.error?.message||e));
    // Wegzeichen der Wanderwege erst zeichnen, wenn die Karte eins braucht
    m.on('styleimagemissing',e=>{if(e.id.startsWith('osmc:')&&!m.hasImage(e.id))m.addImage(e.id,osmcBild(e.id.slice(5)),{pixelRatio:2})});
  }).catch(e=>{console.warn('Offline-Karte nicht verfügbar:',e);status('Die Offline-Karte kann auf diesem Gerät nicht angezeigt werden.')});
  return anzeige;
}
window.rpKarte=()=>gl&&gl.getMaplibreMap();
// Fürs Cockpit (cockpit.js): MapLibre laden und Stil der installierten Offline-Karten (null ohne Karte)
window.rpMapLibre=skripteLaden;
window.rpKartenStil=()=>Z.installiert.length?stil(Z.installiert):null;

/* ---------- Markierte Routen ---------- */
const routenAn=()=>LS.get('kroute',true)!==false;
/** Sichtbarkeit der Routen nach Modus und Schalter (der Stil vergleicht und ändert nur, was anders ist) */
function routenZeigen(){if(gl)anzeige=anzeige.then(()=>gl&&gl.getMaplibreMap().setStyle(stil(Z.installiert)))}
const vorherModus=window.rpModusGeaendert;
window.rpModusGeaendert=()=>{vorherModus?.();routenZeigen()};
window.rpOsmcBild=sym=>osmcBild(sym); // für die Tests

// Wegzeichen aus osmc:symbol = Wegfarbe:Hintergrund[:Vordergrund[:Vordergrund2]][:Text[:Textfarbe]]
// (https://wiki.openstreetmap.org/wiki/Key:osmc:symbol), z. B. red:white:red_bar oder
// blue:white:blue_bar:E8:black. Hintergrund „weiß“, „rot_round“ (Kreis), „_circle“ (Ring), „_frame“
// (Rahmen); Vordergründe als Farbe_Form. Unbekanntes bleibt weg – es gibt immer ein Bild, damit
// MapLibre nicht warnt.
const OSMC_FARBE={black:'#1a1a1a',blue:'#1f5fd6',brown:'#8b5a2b',gray:'#8a8a8a',grey:'#8a8a8a',green:'#2b9a3a',
  orange:'#f08a00',purple:'#8e44ad',red:'#d7191c',white:'#ffffff',yellow:'#f2cf00'};
function osmcBild(sym){
  const P=2,G=20,c=document.createElement('canvas');c.width=c.height=G*P;
  const x=c.getContext('2d');x.scale(P,P);
  const teile=String(sym).split(':').map(t=>t.trim()),klein=teile.map(t=>t.toLowerCase());
  const farbe=n=>OSMC_FARBE[n];
  // Vordergrund: Farbe_Form (red_bar) oder ein Bildname (hiker, shell …); alles andere ist Text
  const istForm=t=>/^[a-z]+(_[a-z]+)+$/.test(t)||['hiker','wheel','shell','ammonit','mine','heart','tower','hexagon','arch','bowl','fork'].includes(t);
  const form=t=>{const m=t.match(/^([a-z]+)_([a-z_]+)$/);return m&&farbe(m[1])&&FORMEN[m[2]]?{f:farbe(m[1]),art:m[2]}:FORMEN[t]?{f:'#1a1a1a',art:t}:null};
  const poly=(...p)=>{x.beginPath();p.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.closePath()};
  const kreis=r=>{x.beginPath();x.arc(10,10,r,0,2*Math.PI)};
  const FORMEN={
    bar:()=>x.fillRect(2,7.3,16,5.4),stripe:()=>x.fillRect(7.3,2,5.4,16),
    cross:()=>{x.fillRect(2,8.2,16,3.6);x.fillRect(8.2,2,3.6,16)},
    x:()=>{x.lineWidth=3;x.beginPath();x.moveTo(3.5,3.5);x.lineTo(16.5,16.5);x.moveTo(16.5,3.5);x.lineTo(3.5,16.5);x.stroke()},
    dot:()=>{kreis(5);x.fill()},circle:()=>{x.lineWidth=2.4;kreis(5.5);x.stroke()},
    triangle:()=>{poly([10,3],[17,16.5],[3,16.5]);x.fill()},triangle_turned:()=>{poly([3,3.5],[17,3.5],[10,17]);x.fill()},
    triangle_line:()=>{x.lineWidth=2;poly([10,4],[16,16],[4,16]);x.stroke()},
    diamond:()=>{poly([10,2.5],[17.5,10],[10,17.5],[2.5,10]);x.fill()},
    diamond_line:()=>{x.lineWidth=2;poly([10,3.5],[16.5,10],[10,16.5],[3.5,10]);x.stroke()},
    lower:()=>x.fillRect(2,10,16,8),upper:()=>x.fillRect(2,2,16,8),top:()=>x.fillRect(2,2,16,8),bottom:()=>x.fillRect(2,10,16,8),
    left:()=>x.fillRect(2,2,8,16),right:()=>x.fillRect(10,2,8,16),corner:()=>{poly([2,2],[18,2],[2,18]);x.fill()},
    rectangle:()=>x.fillRect(5,5,10,10),rectangle_line:()=>{x.lineWidth=2;x.strokeRect(5,5,10,10)},
    turned_T:()=>{x.fillRect(3,14,14,3);x.fillRect(8.5,4,3,10)},
    arch:()=>{x.lineWidth=3;x.beginPath();x.arc(10,13,6,Math.PI,0);x.stroke()},
    bowl:()=>{x.lineWidth=3;x.beginPath();x.arc(10,7,6,0,Math.PI);x.stroke()},
    fork:()=>{x.lineWidth=2.6;x.beginPath();x.moveTo(10,17);x.lineTo(10,10);x.lineTo(4,3);x.moveTo(10,10);x.lineTo(16,3);x.stroke()},
    pointer:()=>{poly([4,3.5],[17,10],[4,16.5]);x.fill()},
    // Jakobsmuschel (Jakobswege): gelbe Strahlen, die sich nach rechts auffächern
    shell:()=>MUSCHEL(),shell_modern:()=>MUSCHEL(),
  };
  const MUSCHEL=()=>{x.strokeStyle=x.fillStyle==='#1a1a1a'?'#f2cf00':x.fillStyle;x.lineWidth=1.6;x.lineCap='round';x.beginPath();
    for(let k=-3;k<=3;k++){const w=k*0.28;x.moveTo(4,10);x.lineTo(4+13*Math.cos(w),10+13*Math.sin(w))}x.stroke()};
  // Hintergrund
  const hg=(klein[1]||'white').match(/^([a-z]+)(?:_(round|circle|frame))?$/)||[];
  const hf=farbe(hg[1])||'#ffffff',rand='rgba(0,0,0,.55)';
  x.lineWidth=1;x.strokeStyle=rand;
  if(hg[2]==='round'){kreis(9);x.fillStyle=hf;x.fill();x.stroke()}
  else if(hg[2]==='circle'){kreis(9);x.fillStyle='#fff';x.fill();x.stroke();x.lineWidth=2.4;x.strokeStyle=hf;kreis(7.6);x.stroke()}
  else if(hg[2]==='frame'){x.fillStyle='#fff';x.fillRect(1,1,18,18);x.strokeRect(1,1,18,18);x.lineWidth=2.4;x.strokeStyle=hf;x.strokeRect(2.6,2.6,14.8,14.8)}
  else{x.fillStyle=hf;x.fillRect(1,1,18,18);x.strokeRect(1,1,18,18)}
  // Vordergründe, dann Text
  let i=2,gemalt=0;
  // (ein leeres Feld ist ein leerer Vordergrund, z. B. blue:white::Q:blue)
  while(i<teile.length&&i<4&&(klein[i]===''&&i+1<teile.length||istForm(klein[i]))){const v=klein[i]&&form(klein[i]);if(v){x.fillStyle=x.strokeStyle=v.f;FORMEN[v.art]();gemalt++}i++}
  const text=(teile[i]||'').slice(0,4),tf=farbe(klein[i+1])||'#1a1a1a';
  if(text){
    x.fillStyle=tf;x.textAlign='center';x.textBaseline='middle';
    x.font=`bold ${text.length<=2?10:text.length===3?8:6.5}px sans-serif`;
    if(gemalt&&tf!=='#ffffff'){x.strokeStyle='rgba(255,255,255,.9)';x.lineWidth=2.2;x.lineJoin='round';x.strokeText(text,10,10.5)} // lesbar auf dem Balken
    x.fillText(text,10,10.5);
  }else if(!gemalt&&farbe(klein[0])&&farbe(klein[0])!==hf){x.fillStyle=farbe(klein[0]);FORMEN.bar()} // nur Wegfarbe
  return x.getImageData(0,0,G*P,G*P);
}

// Kartenstil für Radfahrer (OpenMapTiles-Schema, siehe tests/fixtures/make_karte.py).
// Zoomstufen sind die von MapLibre: eine weniger als in Leaflet.
function stil(regionen){
  const name=['coalesce',['get','name_de'],['get','name']];
  const F={r:['Noto Sans Regular'],b:['Noto Sans Bold'],i:['Noto Sans Italic']};
  const halo={'text-halo-color':'rgba(255,255,255,.9)','text-halo-width':1.4};
  const z=(...stops)=>['interpolate',['exponential',1.5],['zoom'],...stops];
  const strasse=['motorway','trunk','primary','secondary','tertiary','minor','service'];
  const breite=(f)=>z(5,['match',['get','class'],'motorway',1.2*f,'trunk',1*f,'primary',.8*f,0],
    10,['match',['get','class'],'motorway',2.4*f,'trunk',2.2*f,'primary',2*f,'secondary',1.5*f,'tertiary',1.1*f,.6*f],
    14,['match',['get','class'],'motorway',6*f,'trunk',5.5*f,'primary',5*f,'secondary',4.5*f,'tertiary',4*f,'minor',3*f,1.6*f],
    18,['match',['get','class'],'motorway',22*f,'trunk',20*f,'primary',18*f,'secondary',16*f,'tertiary',15*f,'minor',12*f,6*f]);
  const farbe=['match',['get','class'],'motorway','#e990a0','trunk','#f9b29c','primary','#fcd6a4','secondary','#f7fabf','#ffffff'];
  const rand=['match',['get','class'],'motorway','#c0606f','trunk','#c87f6b','primary','#c69a5d','secondary','#a9ae6d','#bdb7b0'];
  const klasse=(...k)=>['match',['get','class'],k,true,false];
  const rad=['any',['==',['get','subclass'],'cycleway'],['in',['get','bicycle'],['literal',['designated','yes']]]];
  const eb=(id,type,layer,o)=>Object.assign({id,type,source:'karte','source-layer':layer},o);
  // Markierte Routen: farbiges Band unter den Wegen, Breite und Farbe nach Rang (1 international … 4 lokal)
  const sicht=modus=>({visibility:routenAn()&&S.modus===modus?'visible':'none'});
  const nachRang=(a,b,c,d)=>['match',['get','rang'],1,a,2,b,3,c,d];
  const band=f=>z(7,nachRang(2.5*f,2.5*f,1.5*f,1.2*f),12,nachRang(7*f,7*f,6*f,5*f),14,nachRang(12*f,12*f,11*f,10*f),18,nachRang(28*f,28*f,26*f,24*f));
  const radFarbe=['case',['==',['get','mtb'],1],'#c0672b',nachRang('#5b34b8','#6b3fc4','#8a64d6','#a78be0')];
  const wanderFarbe=nachRang('#a3002f','#c2185b','#d14b7e','#e0789c');
  const routenName=(layer,farbe,modus)=>eb(layer+'-name','symbol',layer,{minzoom:11,filter:['any',['has','ref'],['has','name']],
    layout:{...sicht(modus),'symbol-placement':'line','symbol-spacing':350,'text-field':['coalesce',['get','ref'],['get','name']],'text-font':F.b,'text-size':10.5,'text-max-angle':30},
    paint:{'text-color':farbe,...halo}});
  return {
    version:8,
    sources:{
      karte:{type:'vector',tiles:[location.origin+APP.kacheln],minzoom:0,maxzoom:14,
        attribution:'© <a href="https://openmaptiles.org/">OpenMapTiles</a>'},
      abdeckung:{type:'geojson',data:{type:'FeatureCollection',features:regionen.filter(r=>r.poly).map(r=>({type:'Feature',properties:{id:r.id},geometry:{type:'MultiPolygon',coordinates:r.poly}}))}}
    },
    layers:[
      // Land nur, wo eine Offline-Karte liegt – sonst scheint die Online-Karte durch
      {id:'land',type:'fill',source:'abdeckung',paint:{'fill-color':'#f2efe9'}},
      eb('acker','fill','landcover',{filter:klasse('farmland'),paint:{'fill-color':'#efeed9'}}),
      eb('wiese','fill','landcover',{filter:klasse('grass'),paint:{'fill-color':'#dbeac4'}}),
      eb('wald','fill','landcover',{filter:klasse('wood'),paint:{'fill-color':'#c6dcb0'}}),
      eb('feucht','fill','landcover',{filter:klasse('wetland'),paint:{'fill-color':'#d7e7dc'}}),
      eb('sand','fill','landcover',{filter:klasse('sand','rock','ice'),paint:{'fill-color':'#ece6da'}}),
      eb('wohnen','fill','landuse',{filter:klasse('residential','suburb','quarter','neighbourhood'),paint:{'fill-color':'#e6e1dc','fill-opacity':z(8,.5,12,1)}}),
      eb('gewerbe','fill','landuse',{filter:klasse('commercial','retail','industrial','railway','garages'),paint:{'fill-color':'#e9e1e5'}}),
      eb('friedhof','fill','landuse',{filter:klasse('cemetery'),paint:{'fill-color':'#cfe0c4','fill-outline-color':'#a9c49a'}}),
      eb('sport','fill','landuse',{filter:klasse('pitch','stadium','playground','track'),paint:{'fill-color':'#d8ecd5'}}),
      eb('schutzgebiet','line','park',{minzoom:8,paint:{'line-color':'#8dbd7b','line-width':z(8,.8,14,2),'line-dasharray':[3,2],'line-opacity':.7}}),
      eb('wasser','fill','water',{paint:{'fill-color':'#aad3df'}}),
      eb('fluss','line','waterway',{paint:{'line-color':'#aad3df','line-width':z(8,['match',['get','class'],'river',1,.3],14,['match',['get','class'],'river',3,'canal',2.5,1.2],18,['match',['get','class'],'river',12,'canal',8,3])}}),
      eb('piste','fill','aeroway',{filter:['==',['geometry-type'],'Polygon'],minzoom:11,paint:{'fill-color':'#dcdce4'}}),
      eb('gebaeude','fill','building',{minzoom:12,paint:{'fill-color':'#ddd5cc','fill-outline-color':'#c6bcb2','fill-opacity':z(12,0,13.5,1)}}),
      eb('grenze2','line','boundary',{filter:['all',['==',['get','admin_level'],2],['!=',['get','maritime'],1]],paint:{'line-color':'#a29dbb','line-width':z(4,1,10,2.5),'line-dasharray':[4,2]}}),
      eb('grenze4','line','boundary',{filter:['all',['==',['get','admin_level'],4],['!=',['get','maritime'],1]],minzoom:5,paint:{'line-color':'#b6b1c9','line-width':z(5,.6,12,1.6),'line-dasharray':[4,2]}}),
      eb('grenze6','line','boundary',{filter:['==',['get','admin_level'],6],minzoom:9,paint:{'line-color':'#c4c0d3','line-width':z(9,.5,14,1.2),'line-dasharray':[2,2]}}),
      // Markierte Routen unter den Wegen: die Wege bleiben darauf sichtbar
      eb('radroute','line','radroute',{minzoom:6,layout:{...sicht('rad'),'line-cap':'round','line-join':'round'},paint:{'line-color':radFarbe,'line-width':band(1),'line-opacity':.5}}),
      eb('wanderroute','line','wanderroute',{minzoom:6,layout:{...sicht('wandern'),'line-cap':'round','line-join':'round'},paint:{'line-color':wanderFarbe,'line-width':band(1),'line-opacity':.5}}),
      // Wege: Feldwege braun gestrichelt, Radwege blau, Fußwege rot gepunktet
      eb('feldweg','line','transportation',{filter:klasse('track'),minzoom:11,layout:{'line-cap':'butt'},paint:{'line-color':'#a87d4f','line-width':z(11,.6,14,1.4,18,3),'line-dasharray':[3,1.5]}}),
      eb('fussweg','line','transportation',{filter:['all',klasse('path'),['!',rad]],minzoom:12,paint:{'line-color':'#e7806f','line-width':z(12,.5,14,1.1,18,2.4),'line-dasharray':[1,1.5]}}),
      eb('radweg','line','transportation',{filter:['all',klasse('path'),rad],minzoom:10,paint:{'line-color':'#3d6de0','line-width':z(10,.7,14,1.8,18,4),'line-dasharray':[3,1.2]}}),
      eb('bahn','line','transportation',{filter:klasse('rail','transit'),minzoom:8,paint:{'line-color':'#9a9a9a','line-width':z(8,.6,14,1.6,18,3)}}),
      eb('faehre','line','transportation',{filter:klasse('ferry'),paint:{'line-color':'#6b8fd2','line-width':1.2,'line-dasharray':[3,2]}}),
      eb('strasse-rand','line','transportation',{filter:['all',['in',['get','class'],['literal',strasse]],['!=',['get','brunnel'],'tunnel']],minzoom:5,
        layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':rand,'line-width':breite(1)}}),
      eb('strasse','line','transportation',{filter:['in',['get','class'],['literal',strasse]],minzoom:5,
        layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':farbe,'line-width':breite(.72),'line-opacity':['match',['get','brunnel'],'tunnel',.6,1]}}),
      // Beschriftungen
      eb('fluss-name','symbol','waterway',{minzoom:12,layout:{'symbol-placement':'line','text-field':name,'text-font':F.i,'text-size':11,'text-letter-spacing':.05},paint:{'text-color':'#4f7fa8',...halo}}),
      eb('see-name','symbol','water_name',{minzoom:10,layout:{'text-field':name,'text-font':F.i,'text-size':12},paint:{'text-color':'#4f7fa8',...halo}}),
      eb('strassen-name','symbol','transportation_name',{minzoom:13,filter:['has','name'],layout:{'symbol-placement':'line','text-field':name,'text-font':F.r,'text-size':z(13,10,18,13),'text-max-angle':30},paint:{'text-color':'#4a4a4a',...halo}}),
      eb('nummer','symbol','transportation_name',{minzoom:7,filter:['all',['has','ref'],klasse('motorway','trunk','primary','secondary')],layout:{'symbol-placement':'line','symbol-spacing':400,'text-field':['get','ref'],'text-font':F.b,'text-size':10,'text-rotation-alignment':'viewport'},paint:{'text-color':'#5a4a30',...halo}}),
      routenName('radroute','#4a2a99','rad'),
      routenName('wanderroute','#8a0a3c','wandern'),
      // Wegzeichen der Wanderwege entlang der Linie, aufrecht
      eb('wanderroute-zeichen','symbol','wanderroute',{minzoom:12,filter:['has','osmc'],layout:{...sicht('wandern'),'symbol-placement':'line','symbol-spacing':220,
        'icon-image':['concat','osmc:',['get','osmc']],'icon-rotation-alignment':'viewport','icon-padding':1}}),
      eb('gipfel','symbol','mountain_peak',{minzoom:11,layout:{'text-field':['concat','▲ ',name,['case',['has','ele'],['concat',' ',['to-string',['get','ele']]],'']],'text-font':F.r,'text-size':11,'text-anchor':'top'},paint:{'text-color':'#6b5a3f',...halo}}),
      eb('weiler','symbol','place',{minzoom:11,filter:klasse('hamlet','suburb','quarter','neighbourhood','isolated_dwelling'),layout:{'text-field':name,'text-font':F.r,'text-size':z(11,10,16,13)},paint:{'text-color':'#555',...halo}}),
      eb('dorf','symbol','place',{minzoom:9,filter:klasse('village'),layout:{'text-field':name,'text-font':F.r,'text-size':z(9,10,14,14),'symbol-sort-key':['coalesce',['get','rank'],99]},paint:{'text-color':'#333',...halo}}),
      eb('stadt','symbol','place',{filter:klasse('city','town'),layout:{'text-field':name,'text-font':F.b,'text-size':z(5,['match',['get','class'],'city',12,10],12,['match',['get','class'],'city',20,15]),'symbol-sort-key':['coalesce',['get','rank'],99]},paint:{'text-color':'#222',...halo}}),
    ]
  };
}

/* ---------- Start ---------- */
zustand();einstellungen();instSig=Z.installiert.map(r=>r.id+'@'+r.v).join();karteAnzeigen();
katalog().then(()=>{hinweis();ersterStart()});
// Orte der Offline-Regionen ergänzen (nach einem neuen Datenstand leert getMeta() den Zwischenspeicher)
if(Z.installiert.length&&navigator.onLine)setTimeout(()=>orteVorladen(Z.installiert),3000);
if(Z.laden.length)aktualisieren();
})();
