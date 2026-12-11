// Routenplanung der Android-App (android/) mit BRouter: Punkte auf der Karte setzen, Profil
// (Rennrad, Trekking, Gravel, MTB) und Schalter wählen; gerechnet wird offline vom Rechendienst
// der App BRouter (android/app/…/Routing.kt). Die fertige Route wird wie eine geöffnete GPX-Datei
// zur Tour – mit Orten, Kilometern, Warnungen und Export.
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html).
// Nutzt die Helfer aus index.html: $, esc, LS, S, map, trackLayer, poiLayer, parseGpx, prepTrack,
// useTrack, setView, fmtKm.
//
// Profile und Schalter kommen aus den Profilen von BRouter (misc/profiles2/*.brf). Ein Schalter ist
// [Kürzel, Beschriftung, Variable im Profil, Wert an, Wert aus, Grundstellung]. BRouter setzt die
// Werte per „extraParams“ vor die erste `assign`-Zeile der Variable – nur Zahlen, kein true/false.
'use strict';
(()=>{
const A=window.RadpausenAndroid;
if(!A||!A.route)return;

const STADT=['stadt','Städte umfahren'],LEISE=['leise','Leise Strecke'],WALD=['wald','Durch Wald und Parks'],
  WASSER=['wasser','An Flüssen und Seen'];
const PROFILE={
  rennrad:{l:'Rennrad',e:'🚴',brf:'fastbike',info:'Asphalt und zügige Straßen, Kraftfahrstraßen aus',sch:[
    ['verkehr','Wenig Verkehr','consider_traffic',1,0.1,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,true],
    [...STADT,'consider_town',1,0,false],[...LEISE,'consider_noise',1,0,false],
    [...WALD,'consider_forest',1,0,false],[...WASSER,'consider_river',1,0,false],
    ['faehre','Keine Fähren','allow_ferries',0,1,false]]},
  trekking:{l:'Trekking',e:'🚲',brf:'trekking',info:'Abseits vom Autoverkehr, auch auf guten Feldwegen',sch:[
    ['radrouten','Ausgeschilderten Radrouten folgen','stick_to_cycleroutes',1,0,false],
    ['sicher','Hauptstraßen ohne Radweg meiden','avoid_unsafe',1,0,false],
    ['verkehr','Wenig Verkehr','consider_traffic',1,0,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,true],
    [...STADT,'consider_town',1,0,false],[...LEISE,'consider_noise',1,0,false],
    [...WALD,'consider_forest',1,0,false],[...WASSER,'consider_river',1,0,false],
    ['treppe','Keine Treppen','allow_steps',0,1,false],
    ['faehre','Keine Fähren','allow_ferries',0,1,false]]},
  gravel:{l:'Gravel',e:'🪨',brf:'gravel',info:'Schotter- und Feldwege, wenig Asphalt',sch:[
    ['radrouten','Radrouten bevorzugen','prefer_cycle_routes',1,0,false],
    ['verkehr','Wenig Verkehr','consider_traffic_estimate',1,0,false],
    ['unbefestigt','Unbefestigte Wege bevorzugen','prefer_unpaved_paths',1,0,false],
    ['steil','Steile Anstiege meiden','avoid_steep_inclines',1,0,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,false],
    [...STADT,'avoid_towns',1,0,false],[...LEISE,'avoid_noise',1,0,false],
    [...WALD,'prefer_forests',1,0,false],[...WASSER,'prefer_rivers',1,0,false],
    ['nass','Bei Nässe (rutschige Wege meiden)','assume_wet_conditions',1,0,false]]},
  mtb:{l:'MTB',e:'🚵',brf:'mtb',info:'Pfade, Wald- und Feldwege',sch:[
    ['sicher','Hauptstraßen ohne Radweg meiden','avoid_unsafe',1,0,false],
    ['steil','Steile Anstiege meiden','hills',1,0,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,true],
    ['treppe','Treppen erlauben','allow_steps',1,0,false],
    ['faehre','Keine Fähren','allow_ferries',0,1,false]]},
};
const AUTONAME=/^(Rennrad|Trekking|Gravel|MTB)-Route [\d.,]+ km$/;

// Gewähltes Profil und Schalter je Profil bleiben gespeichert
const E=Object.assign({profil:'trekking',an:{}},LS.get('routing',{}));
if(!PROFILE[E.profil])E.profil='trekking';
const P={aktiv:false,punkte:[],id:null,name:null,route:null,fehler:null,rechnet:false,auftrag:null,hinweis:'',veraendert:false,verlauf:[]};
let dienst={installiert:true},warte=null,klickTimer=null,nr=0;

const stand=pr=>Object.fromEntries(PROFILE[pr].sch.map(s=>[s[0],E.an[pr]?.[s[0]]??s[5]]));
const optionen=pr=>{const st=stand(pr);return Object.fromEntries(PROFILE[pr].sch.map(s=>[s[2],st[s[0]]?s[3]:s[4]]))};
const merken=()=>LS.set('routing',E);
function dienstPruefen(){try{dienst=JSON.parse(A.routing())||dienst}catch{}}

/* ---------- Oberfläche ---------- */
document.head.insertAdjacentHTML('beforeend',`<style>
#plan{position:absolute;left:8px;right:8px;bottom:8px;z-index:1000;background:var(--card);color:var(--fg);border-radius:12px;box-shadow:0 2px 14px rgba(0,0,0,.3);padding:8px 10px;max-height:62%;overflow:auto}
@media(min-width:900px){#plan{right:408px;max-width:540px}}
@media(max-width:899px){body[data-view=list] #plan{display:none}}
.pprof{display:flex;gap:6px}
.pprof button{flex:1;min-width:0;border:1px solid var(--line);background:var(--chip);border-radius:999px;padding:6px 4px;white-space:nowrap;font-size:14px}
.pprof button[aria-pressed=true]{background:var(--acc);color:var(--acc-fg);border-color:var(--acc);font-weight:600}
#popt summary{cursor:pointer;padding:7px 2px 3px;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pschalter{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:0 10px}
#pschalter label{display:flex;gap:8px;align-items:center;padding:5px 2px;font-size:14px}
#pschalter input{accent-color:var(--acc);width:18px;height:18px;flex:none}
#pinfo{font-size:14px;margin:6px 2px}
#pinfo .fehler{color:var(--bad)}
#pinfo button{margin-top:6px}
.pakt{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.pakt .ghost{padding:7px 10px}
.pakt .primary{margin-left:auto;padding:8px 14px}
.pakt .primary:disabled{opacity:.45}
.wp{width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;color:#fff;background:#2f7bf5;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.wp.s{background:#1f6f4a}.wp.z{background:#b3261e}
#empty .planen-start{margin-top:-4px}
</style>`);
$('main').insertAdjacentHTML('beforeend',`<div id="plan" hidden role="region" aria-label="Route planen">
  <div class="pprof" role="group" aria-label="Profil">${Object.entries(PROFILE).map(([k,p])=>`<button type="button" data-p="${k}" aria-pressed="false" title="${esc(p.info)}"><span aria-hidden="true">${p.e}</span> ${esc(p.l)}</button>`).join('')}</div>
  <details id="popt"><summary>Optionen <span class="mut small" id="poptn"></span></summary><div id="pschalter"></div></details>
  <div id="pinfo" role="status" aria-live="polite"></div>
  <div class="pakt">
    <button type="button" class="ghost" id="phier" title="Start an meinem Standort">📍 Start hier</button>
    <button type="button" class="ghost" id="pzurueck" aria-label="Rückgängig" title="Rückgängig">↶</button>
    <button type="button" class="ghost" id="pumkehren" aria-label="Richtung umkehren" title="Richtung umkehren">⇅</button>
    <button type="button" class="ghost" id="pabbr">Abbrechen</button>
    <button type="button" class="primary" id="pok" disabled>Übernehmen</button>
  </div>
</div>`);
$('#opts').insertAdjacentHTML('beforebegin','<button id="planen" type="button" aria-pressed="false" aria-label="Route planen" title="Route planen (offline mit BRouter)">🧭</button>');
$('#empty label.primary').parentElement.insertAdjacentHTML('afterend','<p class="planen-start"><button type="button" class="ghost" id="planen2">🧭 Route planen</button> <span class="mut small">offline mit der App BRouter</span></p>');

function profilZeigen(){
  for(const b of document.querySelectorAll('.pprof button'))b.setAttribute('aria-pressed',b.dataset.p===E.profil);
  const st=stand(E.profil);
  $('#pschalter').innerHTML=PROFILE[E.profil].sch.map(s=>`<label><input type="checkbox" data-s="${s[0]}"${st[s[0]]?' checked':''}> ${esc(s[1])}</label>`).join('');
  const an=PROFILE[E.profil].sch.filter(s=>st[s[0]]).map(s=>s[1]);
  $('#poptn').textContent=an.length?'· '+an.join(', '):'';
}

function infoZeigen(){
  const el=$('#pinfo'),r=P.route,f=P.fehler;
  let h='';
  if(!dienst.installiert){
    h=`<div>Zum Rechnen braucht Radpausen die kostenlose App <b>BRouter</b> (F-Droid oder Play Store). Sie plant offline auf dem Handy; die Routingdaten für deine Gegend lädst du einmal in BRouter.</div>
      <button type="button" class="ghost" data-a="brouter">BRouter installieren</button>`;
  }else if(f){
    h=`<div class="fehler">${esc(f.text)}</div>${f.knopf?`<button type="button" class="ghost" data-a="brouter">BRouter öffnen</button>`:''}`;
  }else if(P.hinweis)h=esc(P.hinweis);
  else if(P.punkte.length===0)h='Tippe auf die Karte, um den <b>Start</b> zu setzen.';
  else if(P.punkte.length===1)h='Tippe auf das <b>Ziel</b>. Punkte lassen sich verschieben, antippen zum Entfernen.';
  else if(P.rechnet&&!r)h='Route wird berechnet …';
  if(r&&(!f||!dienst.installiert)){
    const z=`<b>${fmtKm(r.km)} km</b>${r.up?` · ↑ ${r.up.toLocaleString('de-DE')} Hm`:''} · ${esc(PROFILE[E.profil].l)}${P.rechnet?' <span class="mut">· wird neu berechnet …</span>':''}`;
    h=dienst.installiert?`<div>${z}</div><div class="mut small">Auf die Route tippen: Zwischenziel einfügen · daneben: Route verlängern. Punkte lassen sich verschieben.</div>`:h;
  }
  el.innerHTML=h;
  $('#pok').disabled=!r||P.rechnet||!!f;
  $('#pzurueck').disabled=!P.verlauf.length;
  $('#pumkehren').disabled=P.punkte.length<2;
}

/* ---------- Karte ---------- */
const lage=L.layerGroup();
function zeichnen(){
  lage.clearLayers();
  if(P.route){
    const ll=P.route.pts.map(p=>[p[0],p[1]]);
    L.polyline(ll,{color:'#2f7bf5',weight:5,opacity:P.rechnet?.45:.9,dashArray:P.rechnet?'6 8':null,interactive:false}).addTo(lage);
    // Unsichtbare, breite Linie darüber: Antippen fügt an dieser Stelle ein Zwischenziel ein
    if(!P.rechnet&&P.punkte.length>=2){
      const t=L.polyline(ll,{weight:30,opacity:0,bubblingMouseEvents:false,className:'ptreffer'});
      t.on('click',e=>{clearTimeout(klickTimer);klickTimer=setTimeout(()=>einfuegen(e.latlng),280)});
      t.on('dblclick',e=>{clearTimeout(klickTimer);map.setZoomAround(e.containerPoint,map.getZoom()+1)});
      t.addTo(lage);
    }
  }
  const n=P.punkte.length;
  P.punkte.forEach((p,i)=>{
    const art=i===0?'s':i===n-1&&n>1?'z':'',txt=i===0?'S':i===n-1&&n>1?'Z':String(i);
    const name=i===0?'Start':i===n-1&&n>1?'Ziel':'Zwischenziel '+i;
    const mk=L.marker(p,{draggable:true,keyboard:false,title:name,zIndexOffset:2000,icon:L.divIcon({className:'',iconSize:[0,0],html:`<div class="wp ${art}">${txt}</div>`})});
    mk.on('dragend',()=>{const ll=mk.getLatLng();sichern();P.punkte[i]=[ll.lat,ll.lng];geaendert()});
    const d=document.createElement('div');
    d.innerHTML=`<b>${esc(name)}</b><div class="acts" style="margin-top:6px"><button type="button" class="ghost">Punkt entfernen</button></div>`;
    d.querySelector('button').onclick=()=>{map.closePopup();sichern();P.punkte.splice(i,1);geaendert()};
    mk.bindPopup(d).addTo(lage);
  });
}
// Antippen setzt einen Punkt – kurz warten, damit ein Doppeltipp (Zoomen) keinen Punkt setzt
map.on('click',e=>{
  if(!P.aktiv)return;
  clearTimeout(klickTimer);
  klickTimer=setTimeout(()=>{sichern();P.punkte.push([e.latlng.lat,e.latlng.lng]);P.hinweis='';geaendert()},280);
});
map.on('dblclick',()=>clearTimeout(klickTimer));
/** Stand der Punkte für „Rückgängig“ merken (vor jeder Änderung) */
function sichern(){P.verlauf.push(P.punkte.map(q=>[q[0],q[1]]));if(P.verlauf.length>100)P.verlauf.shift()}
/**
 * Zwischenziel an der angetippten Stelle der Route einfügen: Wo auf der Route (als Abschnitt i + Anteil)
 * liegt der Tipp, wo liegen die Punkte? Der neue Punkt kommt hinter den letzten Punkt davor.
 */
function einfuegen(ll){
  const r=P.route,n=P.punkte.length;if(!P.aktiv||!r||P.rechnet||n<2)return;
  const pts=r.pts,c=Math.cos(ll.lat*Math.PI/180);
  const xy=p=>[p[1]*c,p[0]];
  // Lage eines Punkts auf der Route: nächster Abschnitt ab Abschnitt „von“ → Abschnitt + Anteil
  const aufRoute=(q,von=0)=>{
    const [qx,qy]=xy(q);let best=von,bd=Infinity;
    for(let i=von;i<pts.length-1;i++){
      const [ax,ay]=xy(pts[i]),[bx,by]=xy(pts[i+1]),dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;
      const t=l?Math.max(0,Math.min(1,((qx-ax)*dx+(qy-ay)*dy)/l)):0,ex=ax+t*dx-qx,ey=ay+t*dy-qy,d=ex*ex+ey*ey;
      if(d<bd){bd=d;best=i+t}
    }
    return best;
  };
  const hier=aufRoute([ll.lat,ll.lng]);
  let k=0,von=0;
  for(let j=1;j<n-1;j++){const w=aufRoute(P.punkte[j],Math.floor(von));von=w;if(w<=hier)k=j}
  sichern();P.punkte.splice(k+1,0,[ll.lat,ll.lng]);P.hinweis='';geaendert();
}

/* ---------- Rechnen ---------- */
function geaendert(vomNutzer=true){
  if(vomNutzer)P.veraendert=true;
  zeichnen();
  clearTimeout(warte);
  P.fehler=null;
  if(P.punkte.length<2){P.route=null;P.rechnet=false;P.auftrag=null;zeichnen();infoZeigen();return}
  P.rechnet=true;zeichnen();infoZeigen();
  warte=setTimeout(rechnen,300);
}
function rechnen(){
  dienstPruefen();
  if(!dienst.installiert){P.rechnet=false;zeichnen();infoZeigen();return}
  const id='r'+(++nr)+'_'+Date.now().toString(36);
  P.auftrag=id;
  const f=A.route(JSON.stringify({id,punkte:P.punkte,profil:PROFILE[E.profil].brf,optionen:optionen(E.profil)}));
  if(f){P.rechnet=false;P.fehler={text:f};zeichnen();infoZeigen()}
}
window.rpRouteFertig=id=>{
  if(!P.aktiv||id!==P.auftrag)return;
  let r=null;try{r=JSON.parse(A.routeErgebnis(id)||'null')}catch{}
  if(!r)return;
  P.rechnet=false;
  if(r.gpx){try{P.route=auswerten(r.gpx)}catch(e){P.fehler={text:e.message}}}
  else{P.fehler=fehlerText(r);if(r.art==='fehlt')dienst.installiert=false}
  zeichnen();infoZeigen();
};
/** GPX von BRouter: Punkte, Länge und Anstieg (BRouter schreibt beides in einen Kommentar). */
function auswerten(gpx){
  const t=prepTrack(parseGpx(gpx,'Route'));
  const km=gpx.match(/track-length\s*=\s*(\d+)/),up=gpx.match(/filtered ascend\s*=\s*(-?\d+)/);
  return {gpx,pts:t.pts,km:km?+km[1]/1000:t.km,up:up?Math.max(0,+up[1]):t.up};
}
/** Fehlertexte von BRouter für Menschen; knopf: „BRouter öffnen“ anbieten */
function fehlerText(r){
  const t=String(r.fehler||'');let m;
  if(r.art==='fehlt')return {text:'BRouter ist nicht installiert.',knopf:1};
  if((m=t.match(/datafile\s+(\S+?)(?:\.rd5)?\s+not found/i)))
    return {text:`In BRouter fehlen die Routingdaten für diese Gegend (Kachel ${m[1]}). Öffne BRouter, tippe auf „Download Manager“ und lade die Kachel.`,knopf:1};
  if(/^Profile .* does not exist/i.test(t))
    return {text:`Das Profil „${PROFILE[E.profil].l}“ (${PROFILE[E.profil].brf}) fehlt in deiner BRouter-Version. Bitte BRouter aktualisieren.`,knopf:1};
  if(/segment directory|config15|base ?dir/i.test(t))
    return {text:'BRouter ist noch nicht eingerichtet. Öffne BRouter einmal und lade dort die Routingdaten für deine Gegend.',knopf:1};
  if(/timeout|killed|memory limit/i.test(t))
    return {text:'Die Berechnung hat zu lange gedauert. Setze Zwischenziele, dann rechnet BRouter kürzere Abschnitte.'};
  if(/not mapped|no track found|position/i.test(t))
    return {text:'Keine Route gefunden. Liegt ein Punkt abseits befahrbarer Wege? Verschiebe ihn etwas.'};
  if(r.art==='dienst')return {text:t,knopf:1};
  return {text:'BRouter: '+t};
}

/* ---------- Ablauf ---------- */
function starten(bearbeiten){
  if(P.aktiv)return;
  dienstPruefen();
  Object.assign(P,{aktiv:true,punkte:[],id:null,name:null,route:null,fehler:null,rechnet:false,auftrag:null,hinweis:'',veraendert:false,verlauf:[]});
  const pl=bearbeiten&&S.track&&LS.get('plaene',{})[S.track.id];
  if(pl){
    P.punkte=pl.p.map(q=>[q[0],q[1]]);P.id=S.track.id;P.name=S.track.name;
    if(PROFILE[pl.pr]){E.profil=pl.pr;if(pl.an)E.an[pl.pr]=pl.an;merken()}
  }
  document.body.classList.add('planen');$('#planen').setAttribute('aria-pressed','true');
  map.closePopup();map.removeLayer(trackLayer);map.removeLayer(poiLayer);lage.addTo(map);
  $('#plan').hidden=false;
  setView('map');
  map.invalidateSize(); // war die Karte ausgeblendet (Listenansicht), kennt sie ihre Größe erst jetzt
  profilZeigen();zeichnen();infoZeigen();
  $('#popt').open=false; // Optionen zu, damit das Feld wenig Karte verdeckt
  if(P.punkte.length>=2){
    // unten um die Höhe des Planungsfelds mehr Rand, damit die Route nicht darunter liegt
    const h=$('#plan').offsetHeight;
    map.fitBounds(L.latLngBounds(P.punkte),{paddingTopLeft:[40,40],paddingBottomRight:[40,40+h]});
    geaendert(false);
  }
}
function beenden(){
  P.aktiv=false;P.auftrag=null;clearTimeout(warte);clearTimeout(klickTimer);
  document.body.classList.remove('planen');$('#planen').setAttribute('aria-pressed','false');
  $('#plan').hidden=true;lage.clearLayers();map.removeLayer(lage);
  trackLayer.addTo(map);poiLayer.addTo(map);
}
function abbrechen(){
  if(P.veraendert&&P.punkte.length>=2&&!confirm(P.id?'Änderungen an der Route verwerfen?':'Geplante Route verwerfen?'))return false;
  beenden();
  if(!S.track)setView('list');
  return true;
}
function uebernehmen(){
  const r=P.route;if(!r||P.rechnet)return;
  const t=prepTrack(parseGpx(r.gpx,'Route')),pr=PROFILE[E.profil];
  t.id=P.id||'t'+Date.now().toString(36);
  t.name=P.name&&!AUTONAME.test(P.name)?P.name:`${pr.l}-Route ${fmtKm(r.km)} km`;
  if(r.up)t.up=r.up;
  // Punkte und Einstellungen merken, damit sich die Route später bearbeiten lässt
  const pl=LS.get('plaene',{});
  pl[t.id]={p:P.punkte.map(q=>[Math.round(q[0]*1e5)/1e5,Math.round(q[1]*1e5)/1e5]),pr:E.profil,an:stand(E.profil)};
  beenden();
  useTrack(t,true);
  const ids=new Set(LS.get('tours',[]).map(x=>x.id));
  for(const k of Object.keys(pl))if(!ids.has(k))delete pl[k];
  LS.set('plaene',pl);
}
function startHier(){
  if(!('geolocation' in navigator))return;
  P.hinweis='Standort wird bestimmt …';infoZeigen();
  navigator.geolocation.getCurrentPosition(pos=>{
    P.hinweis='';if(!P.aktiv)return;
    const p=[pos.coords.latitude,pos.coords.longitude];
    sichern();P.punkte.unshift(p);
    if(P.punkte.length===1)map.setView(p,Math.max(map.getZoom(),13));
    geaendert();
  },e=>{P.hinweis='Standort nicht verfügbar'+(e.code===1?': keine Berechtigung':'');infoZeigen()},{enableHighAccuracy:true,timeout:20000,maximumAge:60000});
}

$('#planen').onclick=()=>starten(false);
$('#planen2').onclick=()=>starten(false);
$('#plan').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.p){E.profil=b.dataset.p;merken();profilZeigen();geaendert();return}
  if(b.dataset.a==='brouter'){A.brouterOeffnen();return}
  switch(b.id){
    case 'phier':startHier();break;
    case 'pzurueck':if(P.verlauf.length){P.punkte=P.verlauf.pop();geaendert()}break;
    case 'pumkehren':sichern();P.punkte.reverse();geaendert();break;
    case 'pabbr':abbrechen();break;
    case 'pok':uebernehmen();break;
  }
});
$('#pschalter').addEventListener('change',e=>{
  const k=e.target.dataset.s;if(!k)return;
  (E.an[E.profil]||(E.an[E.profil]={}))[k]=e.target.checked;merken();profilZeigen();geaendert();
});
// Klicks im Bedienfeld nicht als Kartenklick werten
L.DomEvent.disableClickPropagation($('#plan'));L.DomEvent.disableScrollPropagation($('#plan'));

// „Route bearbeiten“ unter der Zusammenfassung, wenn die Tour hier geplant wurde
const vorher=window.rpNachRender;
window.rpNachRender=()=>{
  vorher?.();
  if(S.track&&LS.get('plaene',{})[S.track.id]&&!$('#pbearb'))
    $('#sum').insertAdjacentHTML('beforeend','<div style="margin-top:8px"><button type="button" class="ghost" id="pbearb">✏️ Route bearbeiten</button></div>');
};
$('#sum').addEventListener('click',e=>{if(e.target.closest('#pbearb'))starten(true)});
// Zurück-Taste: erst Popups, dann die Planung schließen
const zurueck=window.rpZurueck;
window.rpZurueck=()=>{
  if(P.aktiv){
    if([...document.querySelectorAll('dialog[open]')].length||map._popup&&map.hasLayer(map._popup))return zurueck();
    abbrechen();return true;
  }
  return zurueck();
};
// Zurück in der App (z. B. nachdem BRouter installiert oder Routingdaten geladen wurden)
window.rpWiederDa=()=>{
  if(!P.aktiv)return;
  const war=dienst.installiert;dienstPruefen();
  if(dienst.installiert&&(!war||P.fehler)&&P.punkte.length>=2)geaendert(false);else infoZeigen();
};
window.rpPlanung={starten,beenden,P};
if(S.track)window.rpNachRender();
})();
