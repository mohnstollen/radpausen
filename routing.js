// Routenplanung der Android-App (android/) mit BRouter: Punkte auf der Karte setzen, Profil
// (Rad: Rennrad, Trekking, Gravel, MTB · zu Fuß: Wandern, Bergwandern) und Schalter wählen; gerechnet wird offline vom Rechendienst
// der App BRouter (android/app/…/Routing.kt). Die fertige Route wird wie eine geöffnete GPX-Datei
// zur Tour – mit Orten, Kilometern, Warnungen und Export.
//
// Geplante Routen liegen in localStorage „rp.routen“ (Tab „Routen“): Name, Notiz, Profil, Schalter,
// Punkte [lat, lon, Name?] und die Strecke (kompakt wie die Touren). Eigene Profile in „rp.routing“:
// auf Basis eines Profils mit eigenen Schaltern oder als BRouter-Profildatei (.brf, „remoteProfile“).
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html).
// Nutzt die Helfer aus index.html: $, esc, LS, S, map, trackLayer, poiLayer, parseGpx, prepTrack,
// useTrack, setView, render, fmtKm, label, packPts, unpackPts, thin, hoehenprofil, hpMarke.
//
// Profile und Schalter kommen aus den Profilen von BRouter (misc/profiles2/*.brf). Ein Schalter ist
// [Kürzel, Beschriftung, Variable im Profil, Wert an, Wert aus, Grundstellung]. BRouter setzt die
// Werte per „extraParams“ vor die erste `assign`-Zeile der Variable – nur Zahlen, kein true/false.
// fest: Variablen, die das Profil immer setzt (Schalter gehen vor). m: Modus des Profils – die
// Planung zeigt nur die Profile des Modus (S.modus in index.html, Rad oder zu Fuß).
//
// Wandern nutzt hiking-mountain.brf: SAC_scale_limit = schwierigste erlaubte Wegstufe (sac_scale,
// 1 = T1 Wandern … 4 = T4 Alpinwandern), SAC_scale_preferred = bevorzugte Stufe,
// hiking_routes_preference = Aufschlag auf Wege ohne Wanderroute (Faktor 1 + Wert), path_preference
// = Aufschlag auf Straßen und Asphalt, iswet = matschige Wege meiden.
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
  wandern:{m:'wandern',l:'Wandern',e:'🥾',brf:'hiking-mountain',info:'Wander- und Feldwege, Pfade bis T2 (Bergwandern)',
    fest:{SAC_scale_limit:2,SAC_scale_preferred:1},sch:[
    ['markiert','Markierten Wanderwegen folgen','hiking_routes_preference',1,0.2,true],
    ['natur','Naturwege statt Asphalt und Straßen','path_preference',3,0,true],
    ['bergweg','Anspruchsvolle Bergwege erlauben (T3)','SAC_scale_limit',3,2,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,false],
    [...STADT,'consider_town',1,0,false],[...LEISE,'consider_noise',1,0,false],
    [...WALD,'consider_forest',1,0,false],[...WASSER,'consider_river',1,0,false],
    ['nass','Bei Nässe (matschige Wege meiden)','iswet',1,0,false],
    ['treppe','Keine Treppen','allow_steps',0,1,false],
    ['faehre','Keine Fähren','allow_ferries',0,1,false]]},
  bergwandern:{m:'wandern',l:'Bergwandern',e:'⛰️',brf:'hiking-mountain',info:'Bergwege bevorzugt, bis T3 (anspruchsvolles Bergwandern)',
    fest:{SAC_scale_limit:3,SAC_scale_preferred:2,path_preference:3},sch:[
    ['markiert','Markierten Wanderwegen folgen','hiking_routes_preference',1,0.2,true],
    ['alpin','Alpine Wege erlauben (T4, Trittsicherheit nötig)','SAC_scale_limit',4,3,false],
    ['hoehe','Wenig Höhenmeter','consider_elevation',1,0,false],
    ['nass','Bei Nässe (matschige Wege meiden)','iswet',1,0,false]]},
};
const MODUS_PROFIL={rad:'trekking',wandern:'wandern'};
const AUTONAME=/-Route [\d.,]+ km$/;

// Gewähltes Profil (zuletzt gewähltes je Modus in „wahl“) und Schalter je Profil bleiben gespeichert
const E=Object.assign({profil:'trekking',an:{},eigene:[],wahl:{}},LS.get('routing',{}));
/** Eingebautes oder eigenes Profil: {l, e, m, brf | text, sch, fest, info} */
function prof(k){
  if(PROFILE[k])return PROFILE[k];
  const x=E.eigene.find(x=>x.id===k);if(!x)return null;
  if(x.text)return {l:x.l,e:'📄',m:x.m||'rad',brf:'remote',text:x.text,sch:x.sch||[],info:'Eigene BRouter-Profildatei',eigen:1};
  const b=PROFILE[x.basis]||PROFILE.trekking;
  return {l:x.l,e:'⭐',m:b.m,brf:b.brf,sch:b.sch,fest:b.fest,info:'Eigenes Profil auf Basis '+b.l,basis:x.basis,eigen:1};
}
/** Modus eines Profils: rad oder wandern */
const modusVon=k=>prof(k)?.m||'rad';
/** Profil passend zum Modus wählen: das zuletzt dort gewählte, sonst das Standardprofil */
function profilZumModus(){
  if(prof(E.profil)&&modusVon(E.profil)===S.modus)return;
  const w=E.wahl[S.modus];
  E.profil=prof(w)&&modusVon(w)===S.modus?w:MODUS_PROFIL[S.modus];
}
profilZumModus();
const P={aktiv:false,punkte:[],id:null,name:null,route:null,fehler:null,rechnet:false,auftrag:null,hinweis:'',veraendert:false,verlauf:[]};
let dienst={installiert:true},warte=null,klickTimer=null,nr=0;

const stand=pr=>Object.fromEntries(prof(pr).sch.map(s=>[s[0],E.an[pr]?.[s[0]]??s[5]]));
const optionen=pr=>{const st=stand(pr);return {...prof(pr).fest,...Object.fromEntries(prof(pr).sch.map(s=>[s[2],st[s[0]]?s[3]:s[4]]))}};
const merken=()=>{E.wahl[modusVon(E.profil)]=E.profil;if(!LS.set('routing',E))alert('Der Speicher ist voll.')};

/* ---------- Gespeicherte Routen ---------- */
const routenListe=()=>LS.get('routen',[]);
const routeVon=id=>id?routenListe().find(r=>r.id===id):null;
function routenSchreiben(l){
  if(LS.set('routen',l))return true;
  alert('Der Speicher ist voll – lösche ältere Routen im Tab „Routen“.');return false;
}
// Frühere Ablage (nur Punkte je Tour, „rp.plaene“) einmalig in Routen umwandeln
(()=>{
  const pl=LS.get('plaene',null);if(!pl)return;
  const tours=LS.get('tours',[]),l=routenListe();
  for(const [id,x] of Object.entries(pl)){
    const t=tours.find(t=>t.id===id);if(!t||l.some(r=>r.id===id))continue;
    l.push({id,name:t.name,km:t.km,up:prepTrack({pts:unpackPts(t.pts)}).up,pr:x.pr,prl:PROFILE[x.pr]?.l||x.pr,an:x.an,p:x.p,pts:t.pts,t:t.t,g:t.t,k:''});
  }
  if(routenSchreiben(l))localStorage.removeItem('rp.plaene');
})();
function dienstPruefen(){try{dienst=JSON.parse(A.routing())||dienst}catch{}}

/* ---------- Oberfläche ---------- */
document.head.insertAdjacentHTML('beforeend',`<style>
#pmodus{display:flex;gap:4px;margin-bottom:6px}
#pmodus button{border:1px solid var(--line);background:none;border-radius:999px;padding:3px 10px;font-size:13px}
#pmodus button[aria-pressed=true]{background:var(--chip);border-color:var(--acc);font-weight:600}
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
.pprof{overflow-x:auto;scrollbar-width:none}
.pprof button{flex:1 0 auto}
.pprofakt{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 6px}
.pprofakt button{font-size:13px;padding:5px 9px}
#pakt2{display:flex;gap:6px;margin-bottom:6px}
#prund[aria-pressed=true]{background:var(--acc);color:var(--acc-fg)}
@media(max-width:899px){body[data-view=routen] #plan{display:none}body[data-view=routen] #map{display:none}}
@media(min-width:900px){nav{display:flex!important}nav button[data-v=map]{display:none}}
#routen{display:none;padding-bottom:16px}
body[data-view=routen] #routen{display:block}
body[data-view=routen] #empty,body[data-view=routen] #tour{display:none!important}
#rliste{list-style:none;margin:10px 0 0;padding:0}
#rliste li{background:var(--card);border-bottom:1px solid var(--line);padding:8px 12px}
#rliste li:first-child{border-top:1px solid var(--line)}
.r-auf{display:block;width:100%;text-align:left;background:none;border:0;padding:2px 0;min-width:0}
.r-auf b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.r-auf span{display:block}
.r-k{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;margin-top:3px}
.r-akt{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
.r-akt button{font-size:13px;padding:5px 9px}
#pdlg textarea,#pdlg input[type=text]{width:100%;background:var(--chip);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;color:inherit}
#pdlg textarea{min-height:110px;resize:vertical;margin-top:8px}
#pdlg .dlg-foot{gap:8px}
</style>`);
$('main').insertAdjacentHTML('beforeend',`<div id="plan" hidden role="region" aria-label="Route planen">
  <div id="pmodus" role="group" aria-label="Unterwegs"><button type="button" data-m="rad">🚲 Rad</button><button type="button" data-m="wandern">🥾 Zu Fuß</button></div>
  <div class="pprof" role="group" aria-label="Profil"></div>
  <details id="popt"><summary>Optionen <span class="mut small" id="poptn"></span></summary><div id="pschalter"></div>
    <div class="pprofakt"><button type="button" class="ghost" id="pneu">⭐ Als eigenes Profil speichern …</button><button type="button" class="ghost" id="pdatei">📄 Profildatei laden …</button><button type="button" class="ghost" id="pumben" hidden>Umbenennen …</button><button type="button" class="ghost" id="ploesch" hidden>Profil löschen</button></div>
    <input type="file" id="pbrf" accept=".brf,text/plain" hidden></details>
  <div id="pinfo" role="status" aria-live="polite"></div>
  <div class="hp" id="pprofil" style="--hph:54px" hidden></div>
  <div class="pakt">
    <button type="button" class="ghost" id="phier" title="Start an meinem Standort">📍 Start hier</button>
    <button type="button" class="ghost" id="prund" aria-pressed="false" title="Rundtour: zurück zum Start">↻ Rundtour</button>
    <button type="button" class="ghost" id="pzurueck" aria-label="Rückgängig" title="Rückgängig">↶</button>
    <button type="button" class="ghost" id="pumkehren" aria-label="Richtung umkehren" title="Richtung umkehren">⇅</button>
    <button type="button" class="ghost" id="pabbr">Abbrechen</button>
    <button type="button" class="primary" id="pok" disabled>Übernehmen</button>
  </div>
</div>`);
$('#opts').insertAdjacentHTML('beforebegin','<button id="planen" type="button" aria-pressed="false" aria-label="Route planen" title="Route planen (offline mit BRouter)">🧭</button>');
$('#empty label.primary').parentElement.insertAdjacentHTML('afterend','<p class="planen-start"><button type="button" class="ghost" id="planen2">🧭 Route planen</button> <span class="mut small">offline mit der App BRouter</span></p>');
$('#side').insertAdjacentHTML('beforeend',`<div id="routen" role="region" aria-label="Geplante Routen">
  <div class="card"><b>Geplante Routen</b><div class="mut small">Mit 🧭 geplant und übernommen – zum Öffnen antippen.</div>
    <p style="margin:8px 0 0"><button type="button" class="ghost" id="planen3">🧭 Neue Route planen</button></p></div>
  <p class="mut" id="rleer" style="padding:0 14px">Noch keine geplanten Routen.</p>
  <ul id="rliste"></ul></div>`);
$('nav').insertAdjacentHTML('beforeend','<button type="button" data-v="routen" aria-pressed="false">Routen</button>');
document.body.insertAdjacentHTML('beforeend',`<dialog id="pdlg"><form method="dialog">
  <h2 id="pdlgT"></h2><label class="small mut" for="pdlgN">Name</label><input type="text" id="pdlgN" maxlength="60" autocomplete="off">
  <div id="pdlgKB"><textarea id="pdlgK" maxlength="2000" placeholder="Notiz, z. B. Einkehr, Wegzustand, mit wem …" aria-label="Notiz"></textarea></div>
  <div class="dlg-foot"><button class="primary" value="ok">Speichern</button><button class="ghost" value="" style="order:-1">Abbrechen</button></div></form></dialog>`);
/** Name (und Notiz) abfragen → {name, notiz} oder null */
function fragen(titel,name,notiz){
  const d=$('#pdlg');$('#pdlgT').textContent=titel;$('#pdlgN').value=name||'';
  $('#pdlgKB').hidden=notiz==null;$('#pdlgK').value=notiz||'';
  d.returnValue='';d.showModal();$('#pdlgN').focus();
  return new Promise(ok=>d.addEventListener('close',()=>{
    const n=$('#pdlgN').value.trim();ok(d.returnValue==='ok'&&n?{name:n,notiz:$('#pdlgK').value.trim()}:null);
  },{once:true}));
}

function profilZeigen(){
  for(const b of document.querySelectorAll('#pmodus button'))b.setAttribute('aria-pressed',b.dataset.m===S.modus);
  const alle=[...Object.keys(PROFILE),...E.eigene.map(x=>x.id)].filter(k=>modusVon(k)===S.modus);
  $('.pprof').innerHTML=alle.map(k=>{const p=prof(k);return `<button type="button" data-p="${esc(k)}" aria-pressed="${k===E.profil}" title="${esc(p.info)}"><span aria-hidden="true">${p.e}</span> ${esc(p.l)}</button>`}).join('');
  $('.pprof [aria-pressed=true]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  const pr=prof(E.profil),st=stand(E.profil);
  $('#pschalter').innerHTML=pr.sch.length?pr.sch.map(s=>`<label><input type="checkbox" data-s="${esc(s[0])}"${st[s[0]]?' checked':''}> ${esc(s[1])}</label>`).join('')
    :'<p class="mut small" style="margin:4px 2px">Diese Profildatei hat keine Schalter.</p>';
  const an=pr.sch.filter(s=>st[s[0]]).map(s=>s[1]);
  $('#poptn').textContent=an.length?'· '+an.join(', '):'';
  $('#pneu').hidden=!!pr.text;$('#pumben').hidden=$('#ploesch').hidden=!pr.eigen;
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
    const z=`<b>${fmtKm(r.km)} km</b>${r.up?` · ↑ ${r.up.toLocaleString('de-DE')} Hm`:''} · ${esc(prof(E.profil).l)} · ca. ${fmtDauer(r.std)}${P.rechnet?' <span class="mut">· wird neu berechnet …</span>':''}`;
    h=dienst.installiert?`<div>${z}</div><div class="mut small">Auf die Route tippen: Zwischenziel einfügen · daneben: Route verlängern. Punkte lassen sich verschieben.</div>`:h;
  }
  el.innerHTML=h;
  $('#pok').disabled=!r||P.rechnet||!!f;
  $('#pzurueck').disabled=!P.verlauf.length;
  $('#pumkehren').disabled=P.punkte.length<2;
  $('#prund').disabled=P.punkte.length<2;$('#prund').setAttribute('aria-pressed',rund());
}
function profilPlan(){
  const r=P.route;
  if(r)hoehenprofil($('#pprofil'),r.pts,r.cum);else{$('#pprofil').hidden=true;$('#pprofil').innerHTML='';hpMarke(null)}
}
const gleich=(a,b)=>!!a&&!!b&&Math.abs(a[0]-b[0])<1e-7&&Math.abs(a[1]-b[1])<1e-7;
/** Rundtour: Ziel = Start */
const rund=()=>P.punkte.length>=3&&gleich(P.punkte[0],P.punkte[P.punkte.length-1]);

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
  const n=P.punkte.length,ru=rund();
  P.punkte.forEach((p,i)=>{
    if(ru&&i===n-1)return; // Ziel liegt auf dem Start
    const art=i===0?'s':i===n-1&&n>1?'z':'',txt=i===0?'S':i===n-1&&n>1?'Z':String(i);
    const name=(i===0?(ru?'Start und Ziel':'Start'):i===n-1&&n>1?'Ziel':'Zwischenziel '+i)+(p[2]?' · '+p[2]:'');
    const mk=L.marker(p,{draggable:true,keyboard:false,title:name,zIndexOffset:2000,icon:L.divIcon({className:'',iconSize:[0,0],html:`<div class="wp ${art}">${txt}</div>`})});
    mk.on('dragend',()=>{
      const ll=mk.getLatLng();sichern();P.punkte[i]=[ll.lat,ll.lng];
      if(ru&&i===0)P.punkte[n-1]=[ll.lat,ll.lng];
      geaendert();
    });
    const d=document.createElement('div');
    d.innerHTML=`<b>${esc(name)}</b><div class="acts" style="margin-top:6px"><button type="button" class="ghost">Punkt entfernen</button></div>`;
    d.querySelector('button').onclick=()=>{map.closePopup();sichern();P.punkte.splice(i,1);if(ru&&i===0)P.punkte.pop();geaendert()};
    mk.bindPopup(d).addTo(lage);
  });
}
// Antippen setzt einen Punkt – kurz warten, damit ein Doppeltipp (Zoomen) keinen Punkt setzt
map.on('click',e=>{
  if(!P.aktiv)return;
  clearTimeout(klickTimer);
  klickTimer=setTimeout(()=>{
    sichern();const q=[e.latlng.lat,e.latlng.lng];
    if(rund())P.punkte.splice(P.punkte.length-1,0,q);else P.punkte.push(q); // Rundtour bleibt rund
    P.hinweis='';geaendert();
  },280);
});
map.on('dblclick',()=>clearTimeout(klickTimer));
/** Stand der Punkte für „Rückgängig“ merken (vor jeder Änderung) */
function sichern(){P.verlauf.push(P.punkte.map(q=>q.slice()));if(P.verlauf.length>100)P.verlauf.shift()}
/**
 * Zwischenziel an der angetippten Stelle der Route einfügen: Wo auf der Route (als Abschnitt i + Anteil)
 * liegt der Tipp, wo liegen die Punkte? Der neue Punkt kommt hinter den letzten Punkt davor.
 */
function einfuegen(ll){
  const r=P.route;if(!P.aktiv||!r||P.rechnet||P.punkte.length<2)return;
  const k=einfuegeStelle(r.pts,P.punkte,[ll.lat,ll.lng]);
  sichern();P.punkte.splice(k,0,[ll.lat,ll.lng]);P.hinweis='';geaendert();
}
/** Index, an dem ein Punkt q in punkte eingefügt wird, damit die Route pts dort vorbeiführt */
function einfuegeStelle(pts,punkte,q){
  const n=punkte.length,c=Math.cos(q[0]*Math.PI/180);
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
  const hier=aufRoute(q);
  let k=0,von=0;
  for(let j=1;j<n-1;j++){const w=aufRoute(punkte[j],Math.floor(von));von=w;if(w<=hier)k=j}
  return k+1;
}

/* ---------- Rechnen ---------- */
function geaendert(vomNutzer=true){
  if(vomNutzer)P.veraendert=true;
  zeichnen();
  clearTimeout(warte);
  P.fehler=null;
  if(P.punkte.length<2){P.route=null;P.rechnet=false;P.auftrag=null;zeichnen();infoZeigen();profilPlan();return}
  P.rechnet=true;zeichnen();infoZeigen();
  warte=setTimeout(rechnen,300);
}
function rechnen(){
  dienstPruefen();
  if(!dienst.installiert){P.rechnet=false;zeichnen();infoZeigen();return}
  const id='r'+(++nr)+'_'+Date.now().toString(36);
  P.auftrag=id;
  const pr=prof(E.profil),auftrag={id,punkte:P.punkte.map(q=>[q[0],q[1]]),profil:pr.brf,optionen:optionen(E.profil)};
  if(pr.text)auftrag.profilText=pr.text;
  const f=A.route(JSON.stringify(auftrag));
  if(f){P.rechnet=false;P.fehler={text:f};zeichnen();infoZeigen()}
}
window.rpRouteFertig=id=>{
  if(!P.aktiv||id!==P.auftrag)return;
  let r=null;try{r=JSON.parse(A.routeErgebnis(id)||'null')}catch{}
  if(!r)return;
  P.rechnet=false;
  if(r.gpx){try{P.route=auswerten(r.gpx)}catch(e){P.fehler={text:e.message}}}
  else{P.fehler=fehlerText(r);if(r.art==='fehlt')dienst.installiert=false}
  zeichnen();infoZeigen();profilPlan();
};
/** GPX von BRouter: Punkte, Länge und Anstieg (BRouter schreibt beides in einen Kommentar). */
function auswerten(gpx){
  const t=prepTrack(parseGpx(gpx,'Route'));
  const km=gpx.match(/track-length\s*=\s*(\d+)/),up=gpx.match(/filtered ascend\s*=\s*(-?\d+)/);
  const h=zeitKurve(t.pts,t.cum).h;
  return {gpx,pts:t.pts,cum:t.cum,km:km?+km[1]/1000:t.km,up:up?Math.max(0,+up[1]):t.up,std:h[h.length-1]};
}
/** Fehlertexte von BRouter für Menschen; knopf: „BRouter öffnen“ anbieten */
function fehlerText(r){
  const t=String(r.fehler||'');let m;
  if(r.art==='fehlt')return {text:'BRouter ist nicht installiert.',knopf:1};
  if((m=t.match(/datafile\s+(\S+?)(?:\.rd5)?\s+not found/i)))
    return {text:`In BRouter fehlen die Routingdaten für diese Gegend (Kachel ${m[1]}). Öffne BRouter, tippe auf „Download Manager“ und lade die Kachel.`,knopf:1};
  if(/^Profile .* does not exist/i.test(t))
    return {text:`Das Profil „${prof(E.profil).l}“ (${prof(E.profil).brf}) fehlt in deiner BRouter-Version. Bitte BRouter aktualisieren.`,knopf:1};
  if(prof(E.profil).text)
    return {text:`Die Profildatei „${prof(E.profil).l}“ passt nicht zu BRouter: ${t}`};
  if(/segment directory|config15|base ?dir/i.test(t))
    return {text:'BRouter ist noch nicht eingerichtet. Öffne BRouter einmal und lade dort die Routingdaten für deine Gegend.',knopf:1};
  if(/timeout|killed|memory limit/i.test(t))
    return {text:'Die Berechnung hat zu lange gedauert. Setze Zwischenziele, dann rechnet BRouter kürzere Abschnitte.'};
  if(/not mapped|no track found|position/i.test(t))
    return {text:`Keine Route gefunden. Liegt ein Punkt abseits ${S.modus==='wandern'?'begehbarer':'befahrbarer'} Wege? Verschiebe ihn etwas.`};
  if(r.art==='dienst')return {text:t,knopf:1};
  return {text:'BRouter: '+t};
}

/* ---------- Ablauf ---------- */
function starten(bearbeiten){
  if(P.aktiv)return;
  dienstPruefen();
  const pl=bearbeiten&&routeVon(S.track?.id);
  if(pl&&prof(pl.pr))modusSetzen(modusVon(pl.pr)); // zu Fuß geplante Route: Wandern
  Object.assign(P,{aktiv:true,punkte:[],id:null,name:null,route:null,fehler:null,rechnet:false,auftrag:null,hinweis:'',veraendert:false,verlauf:[]});
  if(pl){
    P.punkte=pl.p.map(q=>q.slice());P.id=pl.id;P.name=pl.name;
    if(prof(pl.pr)){E.profil=pl.pr;if(pl.an)E.an[pl.pr]=pl.an;merken()}
    else P.hinweis=`Das Profil „${pl.prl||pl.pr}“ gibt es nicht mehr – gerechnet wird mit „${prof(E.profil).l}“.`;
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
  $('#pprofil').hidden=true;hpMarke(null);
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
  const t=prepTrack(parseGpx(r.gpx,'Route')),pr=prof(E.profil);
  t.id=P.id||'t'+Date.now().toString(36);
  t.name=P.name&&!AUTONAME.test(P.name)?P.name:`${pr.l}-Route ${fmtKm(r.km)} km`;
  if(r.up)t.up=r.up;
  // Als Route speichern (Punkte und Einstellungen, damit sie sich später bearbeiten lässt)
  const alt=routeVon(t.id),jetzt=Date.now(),rd=v=>Math.round(v*1e5)/1e5;
  const neu={id:t.id,name:t.name,km:Math.round(r.km*10)/10,up:r.up||t.up||0,pr:E.profil,prl:pr.l,an:stand(E.profil),
    p:P.punkte.map(q=>q[2]?[rd(q[0]),rd(q[1]),q[2]]:[rd(q[0]),rd(q[1])]),pts:packPts(thin(t.pts,0.02)),t:alt?.t||jetzt,g:jetzt,k:alt?.k||''};
  // Abbiegehinweise von BRouter fürs Cockpit (cockpit.js)
  const h=window.rpHinweiseAusGpx?.(r.gpx);if(h?.length)neu.h=h;
  if(!routenSchreiben([neu,...routenListe().filter(x=>x.id!==t.id)]))return;
  beenden();
  useTrack(t,true);
  routenZeigen();
}
function startHier(){
  if(!('geolocation' in navigator))return;
  P.hinweis='Standort wird bestimmt …';infoZeigen();
  navigator.geolocation.getCurrentPosition(pos=>{
    P.hinweis='';if(!P.aktiv)return;
    const p=[pos.coords.latitude,pos.coords.longitude];
    sichern();
    if(rund()){P.punkte[0]=p;P.punkte[P.punkte.length-1]=p.slice()}else P.punkte.unshift(p);
    if(P.punkte.length===1)map.setView(p,Math.max(map.getZoom(),13));
    geaendert();
  },e=>{P.hinweis='Standort nicht verfügbar'+(e.code===1?': keine Berechtigung':'');infoZeigen()},{enableHighAccuracy:true,timeout:20000,maximumAge:60000});
}

$('#planen').onclick=()=>starten(false);
$('#planen2').onclick=()=>starten(false);
$('#planen3').onclick=()=>starten(false);
$('#plan').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.p){if(!prof(b.dataset.p))return;E.profil=b.dataset.p;merken();profilZeigen();geaendert();return}
  if(b.dataset.m){modusSetzen(b.dataset.m);return}
  if(b.dataset.a==='brouter'){A.brouterOeffnen();return}
  switch(b.id){
    case 'phier':startHier();break;
    case 'pzurueck':if(P.verlauf.length){P.punkte=P.verlauf.pop();geaendert()}break;
    case 'pumkehren':sichern();P.punkte.reverse();geaendert();break;
    case 'prund':
      if(P.punkte.length<2)break;
      sichern();if(rund())P.punkte.pop();else P.punkte.push(P.punkte[0].slice(0,2));
      geaendert();break;
    case 'pneu':profilNeu();break;
    case 'pdatei':$('#pbrf').click();break;
    case 'pumben':profilUmbenennen();break;
    case 'ploesch':profilLoeschen();break;
    case 'pabbr':abbrechen();break;
    case 'pok':uebernehmen();break;
  }
});
$('#pschalter').addEventListener('change',e=>{
  const k=e.target.dataset.s;if(!k)return;
  (E.an[E.profil]||(E.an[E.profil]={}))[k]=e.target.checked;merken();profilZeigen();geaendert();
});
/* ---------- Eigene Profile ---------- */
const neueId=()=>'e'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
/** Schalter aus einer BRouter-Profildatei: „assign x = true # %x% | Beschreibung | boolean“ */
function brfSchalter(text){
  const out=[],re=/^[ \t]*assign[ \t]+([A-Za-z_]\w{0,40})[ \t]*=?[ \t]*(true|false)[ \t]*#[ \t]*%\1%[ \t]*\|([^|\n]*)\|[ \t]*boolean/gm;
  let m;while((m=re.exec(text))&&out.length<30)out.push([m[1],(m[3].trim()||m[1]).slice(0,90),m[1],1,0,m[2]==='true']);
  return out;
}
async function profilNeu(){
  const pr=prof(E.profil),a=await fragen('Eigenes Profil speichern',`${pr.l} (eigen)`);if(!a)return;
  const id=neueId();
  E.eigene.push({id,l:a.name.slice(0,40),basis:pr.basis||E.profil});
  E.an[id]={...stand(E.profil)};E.profil=id;merken();profilZeigen();infoZeigen();
}
$('#pbrf').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const text=await f.text();
  if(text.length>200000||!/---context:global/.test(text)){alert('Das ist keine BRouter-Profildatei (.brf).');return}
  const a=await fragen('Profildatei übernehmen',f.name.replace(/\.brf$/i,''));if(!a)return;
  const id=neueId();
  E.eigene.push({id,l:a.name.slice(0,40),text,sch:brfSchalter(text),m:S.modus});
  E.profil=id;merken();profilZeigen();geaendert();
};
async function profilUmbenennen(){
  const x=E.eigene.find(x=>x.id===E.profil);if(!x)return;
  const a=await fragen('Profil umbenennen',x.l);if(!a)return;
  x.l=a.name.slice(0,40);merken();profilZeigen();infoZeigen();
}
function profilLoeschen(){
  const x=E.eigene.find(x=>x.id===E.profil);if(!x||!confirm(`Profil „${x.l}“ löschen?`))return;
  E.eigene=E.eigene.filter(y=>y!==x);delete E.an[x.id];
  E.profil=PROFILE[x.basis]?x.basis:MODUS_PROFIL[S.modus];merken();profilZeigen();geaendert();
}

/* ---------- Tab „Routen“ ---------- */
function routenZeigen(){
  const l=routenListe();
  $('#rleer').hidden=!!l.length;
  $('#rliste').innerHTML=l.map(r=>{
    const p=prof(r.pr),info=[`${fmtKm(r.km)} km`,r.up?`↑ ${r.up.toLocaleString('de-DE')} Hm`:'',`${p?p.e:'🧭'} ${p?p.l:r.prl||r.pr}`,new Date(r.g).toLocaleDateString('de-DE')].filter(Boolean).join(' · ');
    return `<li data-id="${esc(r.id)}"><button type="button" class="r-auf" data-a="auf"><b>${S.track?.id===r.id?'▶ ':''}${esc(r.name)}</b><span class="mut small">${esc(info)}</span>${r.k?`<span class="r-k">💬 ${esc(r.k)}</span>`:''}</button>
      <div class="r-akt"><button type="button" class="ghost" data-a="bearb">✏️ Bearbeiten</button><button type="button" class="ghost" data-a="notiz">📝 Name & Notiz</button><button type="button" class="ghost" data-a="del" aria-label="${esc(r.name)} löschen">🗑</button></div></li>`;
  }).join('');
}
/** Gespeicherte Route als aktuelle Strecke öffnen */
function oeffnen(id){
  const r=routeVon(id);if(!r)return false;
  if(prof(r.pr))modusSetzen(modusVon(r.pr));
  const t=prepTrack({id:r.id,name:r.name,pts:unpackPts(r.pts)});if(r.up)t.up=r.up;
  useTrack(t,true);return true;
}
$('#rliste').addEventListener('click',async e=>{
  const b=e.target.closest('button[data-a]');if(!b)return;
  const id=b.closest('li').dataset.id,r=routeVon(id);if(!r)return;
  switch(b.dataset.a){
    case 'auf':oeffnen(id);break;
    case 'bearb':if(oeffnen(id))starten(true);break;
    case 'notiz':{
      const a=await fragen('Name und Notiz',r.name,r.k||'');if(!a)return;
      const l=routenListe(),x=l.find(x=>x.id===id);if(!x)return;
      x.name=a.name;x.k=a.notiz;if(!routenSchreiben(l))return;
      const tours=LS.get('tours',[]),tx=tours.find(t=>t.id===id);if(tx){tx.name=a.name;LS.set('tours',tours)}
      if(S.track?.id===id){S.track.name=a.name;render()}
      routenZeigen();break;
    }
    case 'del':
      if(!confirm(`Route „${r.name}“ löschen?`))return;
      routenSchreiben(routenListe().filter(x=>x.id!==id));
      if(S.track?.id===id)render();
      routenZeigen();break;
  }
});
$('nav button[data-v=routen]').onclick=()=>{routenZeigen();setView('routen')};

/* ---------- Ort aus der Liste als Zwischenziel ---------- */
window.rpPopupAktion=o=>routeVon(S.track?.id)&&!P.aktiv?`<button type="button" class="ghost pzw" data-i="${S.pois.indexOf(o)}">➕ Als Zwischenziel</button>`:'';
map.on('popupopen',e=>{const b=e.popup.getElement()?.querySelector('.pzw');if(b)b.onclick=()=>ortEinfuegen(S.pois[+b.dataset.i])});
function ortEinfuegen(o){
  const r=routeVon(S.track?.id);if(!o||!r||P.aktiv)return;
  const q=[o.lat,o.lon,label(o)],k=einfuegeStelle(S.track.pts,r.p,q);
  map.closePopup();
  starten(true);
  sichern();P.punkte.splice(k,0,q);P.hinweis=`„${label(o)}“ ist jetzt Zwischenziel.`;geaendert();
}

// Klicks im Bedienfeld nicht als Kartenklick werten
L.DomEvent.disableClickPropagation($('#plan'));L.DomEvent.disableScrollPropagation($('#plan'));

// „Route bearbeiten“ unter der Zusammenfassung, wenn die Tour hier geplant wurde
const vorher=window.rpNachRender;
window.rpNachRender=()=>{
  vorher?.();
  const r=routeVon(S.track?.id);
  if(r&&!$('#pbearb'))
    $('#sum').insertAdjacentHTML('beforeend',`${r.k?`<div class="r-k">💬 ${esc(r.k)}</div>`:''}<div style="margin-top:8px"><button type="button" class="ghost" id="pbearb">✏️ Route bearbeiten</button></div>`);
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
// Modus gewechselt (Einstellungen oder Umschalter im Planungsfeld): passendes Profil wählen
const vorherModus=window.rpModusGeaendert;
window.rpModusGeaendert=()=>{
  vorherModus?.();
  const war=E.profil;profilZumModus();
  if(E.profil!==war)merken();
  if(P.aktiv){profilZeigen();geaendert()}
};
window.rpPlanung={starten,beenden,P};
if(S.track)window.rpNachRender();
})();
