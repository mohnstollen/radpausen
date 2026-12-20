// Fahrradcomputer („Cockpit“) der Android-App: eine geöffnete oder geplante Strecke abfahren.
// Vollbild mit drehender Karte (Fahrtrichtung oben), Pfeil zum nächsten Abzweig, Tempo, Restweg,
// Ankunft nach Streckenprofil, nächsten Pausenorten (offen bei Ankunft?), Warnung beim Abkommen von
// der Strecke, Höhenvorschau, Sonnenuntergang und Fahrdaten. „Probefahrt“ spielt die Strecke im
// Zeitraffer ab – zum Ausprobieren ohne Rad.
//
// Abzweige: Routen aus der Planung (routing.js) bringen die Abbiegehinweise von BRouter mit
// (GPX im Stil von OsmAnd, gespeichert als „h“ in rp.routen). Für andere Strecken werden sie aus dem
// Verlauf geschätzt (Richtungswechsel ab 35° auf 30 m).
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html).
// Nutzt die Helfer aus index.html: $, esc, LS, S, CAT, ORDER, RAD, dist, project, fmtKm, fmtM, hm,
// when, hoursAt, label, APP; aus karten.js rpMapLibre und rpKartenStil.
'use strict';
(()=>{
const A=window.RadpausenAndroid;
if(!A)return;

/* ---------- Abbiegehinweise ---------- */
// Art: C geradeaus, L/R abbiegen, SL/SR leicht, HL/HR scharf, KL/KR halten, U wenden,
// K Kreisverkehr, Z Ziel. Winkel in Grad, negativ = links.
const ART={C:['geradeaus',0],L:['links abbiegen',-90],R:['rechts abbiegen',90],SL:['leicht links',-40],SR:['leicht rechts',40],
  HL:['scharf links',-140],HR:['scharf rechts',140],KL:['links halten',-25],KR:['rechts halten',25],U:['wenden',180],K:['Kreisverkehr',0],Z:['Ziel',0]};
// Befehle von BRouter (VoiceHint.getCommandString)
const BEFEHL={C:'C',TL:'L',TR:'R',TSLL:'SL',TSLR:'SR',TSHL:'HL',TSHR:'HR',KL:'KL',KR:'KR',EL:'KL',ER:'KR',TLU:'U',TU:'U',TRU:'U'};
/**
 * Hinweise aus dem GPX von BRouter (turnInstructionFormat=osmand): <rte><rtept lat lon> mit
 * <extensions><turn>TL</turn><turn-angle>-90</turn-angle>. Kurzform [lat·1e5, lon·1e5, Art, Winkel, Ausfahrt].
 */
function hinweiseAusGpx(gpx){
  try{
    const doc=new DOMParser().parseFromString(gpx,'application/xml'),out=[];
    for(const p of doc.getElementsByTagNameNS('*','rtept')){
      const cmd=p.getElementsByTagNameNS('*','turn')[0]?.textContent.trim().toUpperCase();if(!cmd)continue;
      const lat=+p.getAttribute('lat'),lon=+p.getAttribute('lon');if(!isFinite(lat)||!isFinite(lon))continue;
      let w=parseFloat(p.getElementsByTagNameNS('*','turn-angle')[0]?.textContent),art=BEFEHL[cmd],nr=0;
      const m=cmd.match(/^RN[DL]B(\d+)$/);
      if(m){art='K';nr=+m[1]}
      if(!art)continue; // BL (Luftlinie), OFFR …
      if(!isFinite(w))w=ART[art][1];
      out.push([Math.round(lat*1e5),Math.round(lon*1e5),art,Math.round(w),nr]);
    }
    return out;
  }catch{return []}
}
window.rpHinweiseAusGpx=hinweiseAusGpx;

/* ---------- Geometrie der Strecke ---------- */
const kurs=(a,b)=>{const y=Math.sin((b[1]-a[1])*RAD)*Math.cos(b[0]*RAD),x=Math.cos(a[0]*RAD)*Math.sin(b[0]*RAD)-Math.sin(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.cos((b[1]-a[1])*RAD);return (Math.atan2(y,x)/RAD+360)%360};
const winkel=w=>((w%360)+540)%360-180; // auf −180 … 180
function idxBei(t,km){const c=t.cum;let a=0,b=c.length-1;if(km<=0)return 0;if(km>=c[b])return b-1;while(b-a>1){const m=(a+b)>>1;if(c[m]<=km)a=m;else b=m}return a}
/** Punkt [lat, lon, Höhe] bei Kilometer km (Höhen ohne Lücken aus D.ele) */
function punktBei(km){
  const t=D.t,c=t.cum,i=idxBei(t,km),j=Math.min(i+1,c.length-1),u=c[j]>c[i]?Math.min(1,Math.max(0,(km-c[i])/(c[j]-c[i]))):0,a=t.pts[i],b=t.pts[j];
  return [a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,D.ele[i]+(D.ele[j]-D.ele[i])*u];
}
/** Anstieg vom Start bis km (m) */
function hoch(km){const c=D.t.cum,i=idxBei(D.t,km),j=Math.min(i+1,c.length-1),u=c[j]>c[i]?Math.min(1,Math.max(0,(km-c[i])/(c[j]-c[i]))):0;return D.auf[i]+(D.auf[j]-D.auf[i])*u}
/** Nächster Punkt der Strecke zwischen Kilometer von und bis: {d (km), km} */
function naechster(q,von,bis){
  const t=D.t,kx=111.32*Math.cos(q[0]*RAD),ky=110.574;let best={d:Infinity,km:0};
  for(let i=Math.max(1,idxBei(t,von)+1);i<t.pts.length&&t.cum[i-1]<=bis;i++){
    const a=t.pts[i-1],b=t.pts[i];
    const ax=(q[1]-a[1])*kx,ay=(q[0]-a[0])*ky,sx=(b[1]-a[1])*kx,sy=(b[0]-a[0])*ky,l2=sx*sx+sy*sy;
    const u=l2?Math.min(1,Math.max(0,(ax*sx+ay*sy)/l2)):0,d=Math.hypot(ax-u*sx,ay-u*sy);
    if(d<best.d)best={d,km:t.cum[i-1]+u*(t.cum[i]-t.cum[i-1])};
  }
  return best;
}
/** Position auf der Strecke: erst nahe der letzten (Hin- und Rückweg, Schleifen), sonst überall */
function aufStrecke(q,letzte){
  if(letzte!=null){const r=naechster(q,letzte-0.3,letzte+3);if(r.d<0.06)return r}
  const p=project(D.t,q);return {d:p.d,km:p.km};
}

/** Abzweige aus dem Verlauf schätzen: alle 10 m Kurs auf 30 m davor und danach vergleichen */
function hinweiseGeometrie(){
  const t=D.t,s=[],out=[],k=3;
  for(let d=0;d<=t.km;d+=0.01)s.push(punktBei(d));
  const dw=new Array(s.length).fill(0);
  for(let i=k;i<s.length-k;i++)dw[i]=winkel(kurs(s[i],s[i+k])-kurs(s[i-k],s[i]));
  for(let i=4;i<s.length-4;){
    if(Math.abs(dw[i])<35){i++;continue}
    let j=i,b=i;
    while(j<s.length-k&&Math.abs(dw[j])>=20&&Math.sign(dw[j])===Math.sign(dw[i])){if(Math.abs(dw[j])>Math.abs(dw[b]))b=j;j++}
    const w=dw[b],a=Math.abs(w),l=w<0?'L':'R';
    const art=a>=170?'U':a>=130?'H'+l:a>=60?l:'S'+l;
    out.push({km:b*0.01,art,w:Math.round(w),nr:0,q:s[b]});
    i=j+1;
  }
  return out;
}
/** Gespeicherte Hinweise der Route auf die Strecke legen (der Reihe nach, damit Schleifen stimmen) */
function hinweiseLegen(h){
  const out=[];let von=0;
  for(const [la,lo,art,w,nr] of h){
    const q=[la/1e5,lo/1e5];let r={d:Infinity,km:von};
    const t=D.t;
    for(let i=Math.max(1,idxBei(t,von-0.02)+1);i<t.pts.length;i++){
      const x=naechster(q,t.cum[i-1],t.cum[i-1]);if(x.d<r.d)r=x;
      if(r.d<0.02&&t.cum[i-1]>r.km+0.3)break;
    }
    if(r.d>0.1)r=aufStrecke(q,null);
    if(r.d>0.1)continue;
    von=r.km;out.push({km:r.km,art,w,nr,q});
  }
  return out;
}

/* ---------- Zustand ---------- */
let D=null; // Strecke mit Höhen, Anstieg, Hinweisen
const C={offen:false,km:null,ab:false,abN:0,weg:null,me:null,v:0,vZeit:0,kurs:null,gen:null,fehler:'',
  letzte:null,sim:null,folgen:true,nord:!!LS.get('cknord',false),zoom:LS.get('ckzoom',16),akku:-1};
let F=null; // laufende Fahrt: {id, km, zeit, pause, kmStart, kmBis, start, letzter}
let K=null,ich=null,kGeladen=false,ichDrauf=false,kamera='',pois=new Map(),poiKm=null,erledigtKm=-1,watch=null,uhr=null,folgenTimer=null,zeichnenAn=false;

const jetzt=()=>Date.now()+(C.sim?C.sim.vor:0);
const an=c=>typeof katAn==='function'?katAn(c):!!S.cats[c];
const zuFussAn=()=>typeof zuFuss==='function'&&zuFuss()&&typeof dauer==='function';

function vorbereiten(t){
  const n=t.pts.length,ele=t.pts.map(p=>p[2]);let v=NaN;
  for(let i=0;i<n;i++){if(isFinite(ele[i]))v=ele[i];else ele[i]=v}
  for(let i=n-1;i>=0;i--){if(isFinite(ele[i]))v=ele[i];else ele[i]=v}
  const hatHoehe=isFinite(ele[0]);if(!hatHoehe)ele.fill(0);
  // Anstieg bis zu jedem Punkt, mit 4 m Hysterese wie in prepTrack
  const auf=new Array(n);let s=0,ref=ele[0];
  for(let i=0;i<n;i++){if(ele[i]>ref+4){s+=ele[i]-ref;ref=ele[i]}else if(ele[i]<ref-4)ref=ele[i];auf[i]=s}
  D={t,ele,auf,hatHoehe,hinw:[],geschaetzt:false};
  const r=LS.get('routen',[]).find(r=>r.id===t.id);
  if(r?.h?.length)D.hinw=hinweiseLegen(r.h);else{D.hinw=hinweiseGeometrie();D.geschaetzt=true}
  D.hinw.push({km:t.km,art:'Z',w:0,nr:0,q:t.pts[n-1]});
}

/* ---------- Zeit bis zum Ziel ---------- */
// Rad: Strecke / Schnitt aus den Einstellungen + Anstieg / 600 Hm je Stunde. Zu Fuß (falls index.html
// den Wandermodus hat): Gehzeit nach DIN 33466 über dauer(). Unterwegs lernt die Schätzung aus der
// eigenen Fahrt: Verhältnis von tatsächlicher Fahrzeit (ohne Pausen) zur geschätzten.
const STEIG=600;
function stunden(a,b){
  if(b<=a)return 0;
  if(zuFussAn())return Math.max(0,dauer(D.t,b)-dauer(D.t,a));
  return (b-a)/S.speed+(D.hatHoehe?(hoch(b)-hoch(a))/STEIG:0);
}
function faktor(){
  if(!F||F.kmStart==null||C.km==null)return 1;
  const gefahren=C.km-F.kmStart,soll=stunden(F.kmStart,C.km);
  if(gefahren<1||F.zeit<3*6e4||soll<=0)return 1;
  const f=Math.min(2,Math.max(0.5,F.zeit/36e5/soll)),w=Math.min(1,gefahren/10);
  return 1-w+w*f;
}
const ankunft=km=>jetzt()+stunden(C.km??0,km)*faktor()*36e5;

/* ---------- Fahrt (bleibt beim Schließen und Neustart der App erhalten) ---------- */
function neueFahrt(){return {id:D.t.id,km:0,zeit:0,pause:0,kmStart:null,start:jetzt(),letzter:0}}
function fahrtLaden(){
  const f=LS.get('fahrt',null);
  F=f&&f.id===D.t.id&&Date.now()-f.letzter<12*36e5?f:neueFahrt();
}
let gesichert=0;
function fahrtSichern(sofort){if(C.sim||!F)return;if(sofort||Date.now()-gesichert>15e3){gesichert=Date.now();LS.set('fahrt',F)}}
// App geht in den Hintergrund oder wird beendet: sofort sichern
document.addEventListener('visibilitychange',()=>{if(document.hidden&&C.offen)fahrtSichern(true)});
addEventListener('pagehide',()=>{if(C.offen)fahrtSichern(true)});

/* ---------- Oberfläche ---------- */
document.head.insertAdjacentHTML('beforeend',`<style>
#ck{position:fixed;inset:0;z-index:3000;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}
#ck[hidden]{display:none}
.ck-abzw{display:flex;align-items:center;gap:10px;background:var(--acc);color:var(--acc-fg);padding:8px 10px;min-height:96px}
.ck-abzw.ab{background:var(--bad);color:#fff}
.ck-abzw.warte{background:var(--chip);color:var(--fg)}
#ckpf{width:76px;height:76px;flex:none}
#ckpf svg{width:100%;height:100%;display:block}
.ck-at{flex:1;min-width:0;display:flex;flex-direction:column}
#ckad{font-size:40px;line-height:1.05;font-weight:700;font-variant-numeric:tabular-nums}
#ckat{font-size:18px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#ckdann{font-size:14px;opacity:.85;min-height:1.2em}
#ckzu{align-self:flex-start;background:rgba(255,255,255,.18);color:inherit;border:0;border-radius:10px;width:44px;height:44px;font-size:20px}
.ck-karte{position:relative;flex:1;min-height:120px}
#ckkarte{position:absolute;inset:0}
#ckkarte .maplibregl-ctrl-attrib{font-size:10px}
.ck-kn{position:absolute;right:8px;top:8px;display:flex;flex-direction:column;gap:8px;z-index:2}
.ck-kn button{width:48px;height:48px;border-radius:12px;border:0;background:var(--card);color:var(--fg);font-size:22px;box-shadow:0 1px 5px rgba(0,0,0,.35)}
.ck-sim{position:absolute;left:8px;top:8px;z-index:2;background:#e8590c;color:#fff;font-weight:700;border-radius:8px;padding:4px 9px;font-size:13px}
.ck-hinw{position:absolute;left:8px;bottom:8px;z-index:2;background:var(--card);border-radius:8px;padding:3px 8px;font-size:12px;box-shadow:var(--shadow)}
.ck-ich{width:38px;height:38px}
.ck-ich svg{width:100%;height:100%;display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))}
.ck-mk{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:16px;background:var(--c);border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45)}
.ck-mk.cl{filter:grayscale(.8);opacity:.7}
.ck-seite{display:flex;flex-direction:column;background:var(--card)}
.ck-seite>*{flex:none}
.ck-hp{height:58px;position:relative;margin:4px 10px 0}
.ck-hp svg{position:absolute;inset:0;width:100%;height:100%}
.ck-hp span{position:absolute;font-size:11px;color:var(--mut);top:0}
.ck-werte{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.ck-w{background:var(--card);padding:5px 8px;display:flex;flex-direction:column;min-width:0}
.ck-w>span{font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ck-w>b{font-size:28px;line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap}
.ck-w>b small{font-size:14px;font-weight:600;margin-left:2px}
.ck-w>small{font-size:13px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cktempo{font-size:36px}
.ck-pausen{display:flex;gap:6px;overflow-x:auto;padding:6px 8px;scrollbar-width:none;min-height:42px}
.ck-p{flex:none;display:flex;align-items:center;gap:5px;background:var(--chip);border-radius:999px;padding:4px 10px 4px 6px;font-size:14px;white-space:nowrap}
.ck-p b{font-variant-numeric:tabular-nums}
.ck-p .open{font-size:12px}.ck-p .closed{font-size:12px}
.ck-fuss{display:flex;align-items:center;gap:6px;padding:4px 8px 6px;font-size:13px}
.ck-fuss #cksonne{flex:1;min-width:0}
.ck-fuss .warn{color:var(--warn);font-weight:600}
.ck-fuss button{padding:7px 10px}
@media(orientation:landscape) and (min-width:600px){
  #ck{display:grid;grid-template-columns:1fr minmax(300px,38%);grid-template-rows:auto 1fr;grid-template-areas:"karte abzw" "karte seite"}
  .ck-abzw{grid-area:abzw}.ck-karte{grid-area:karte}.ck-seite{grid-area:seite;overflow:auto}
  .ck-abzw{min-height:84px}#ckpf{width:64px;height:64px}#ckad{font-size:34px}
  .ck-w>b{font-size:23px}#cktempo{font-size:28px}.ck-hp{height:46px}
}
</style>`);
document.body.insertAdjacentHTML('beforeend',`<div id="ck" hidden role="region" aria-label="Cockpit">
  <div class="ck-abzw" id="ckabzw" aria-live="polite"><div id="ckpf" aria-hidden="true"></div><div class="ck-at"><b id="ckad"></b><span id="ckat"></span><small id="ckdann"></small></div><button type="button" id="ckzu" aria-label="Cockpit schließen">✕</button></div>
  <div class="ck-karte"><div id="ckkarte"></div>
    <div class="ck-kn"><button type="button" id="ckplus" aria-label="Näher heran">+</button><button type="button" id="ckminus" aria-label="Weiter weg">−</button><button type="button" id="cknord" aria-label="Karte nach Norden oder Fahrtrichtung ausrichten">🧭</button><button type="button" id="ckfolgen" aria-label="Wieder der Position folgen" hidden>⌖</button></div>
    <div class="ck-sim" id="cksim" hidden></div><div class="ck-hinw mut" id="ckgesch" hidden>Abzweige aus dem Streckenverlauf geschätzt</div></div>
  <div class="ck-seite">
    <div class="ck-hp" id="ckhp"></div>
    <div class="ck-werte">
      <div class="ck-w"><span>Tempo</span><b id="cktempo">–</b><small id="ckschnitt"></small></div>
      <div class="ck-w"><span>Bis zum Ziel</span><b id="ckrest">–</b><small id="ckgef"></small></div>
      <div class="ck-w"><span>Ankunft</span><b id="ckan">–</b><small id="ckdauer"></small></div>
      <div class="ck-w"><span>Noch bergauf</span><b id="ckhm">–</b><small id="cksteig"></small></div>
      <div class="ck-w"><span>Fahrzeit</span><b id="ckzeit">–</b><small id="ckpause"></small></div>
      <div class="ck-w"><span>Uhrzeit</span><b id="ckuhr">–</b><small id="ckakku"></small></div>
    </div>
    <div class="ck-pausen" id="ckpausen"></div>
    <div class="ck-fuss"><span id="cksonne"></span><button type="button" class="ghost" id="ckprobe">▶ Probefahrt</button><button type="button" class="ghost" id="ckneu">Fahrt neu</button></div>
  </div>
</div>`);

/* ---------- Pfeile ---------- */
function pfeil(h){
  const st='fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"';
  const kopf=(x,y,a)=>{const dx=Math.sin(a*RAD),dy=-Math.cos(a*RAD),px=Math.cos(a*RAD),py=Math.sin(a*RAD);
    return `<polygon fill="currentColor" points="${(x+dx*16).toFixed(1)},${(y+dy*16).toFixed(1)} ${(x+px*15).toFixed(1)},${(y+py*15).toFixed(1)} ${(x-px*15).toFixed(1)},${(y-py*15).toFixed(1)}"/>`};
  let inner;
  if(h.art==='Z')inner=`<path ${st} d="M30,92V14"/><path fill="currentColor" d="M34,14h44l-10,16l10,16h-44z"/>`;
  else if(h.art==='U')inner=`<path ${st} d="M64,92V44a17,17 0 0 0-34,0v22"/>${kopf(30,70,180)}`;
  else if(h.art==='K'){
    const a=h.w||0,ex=50+Math.sin(a*RAD)*34,ey=44-Math.cos(a*RAD)*34;
    inner=`<circle cx="50" cy="44" r="17" ${st} stroke-width="8"/><path ${st} d="M50,92V61"/><path ${st} d="M${(50+Math.sin(a*RAD)*17).toFixed(1)},${(44-Math.cos(a*RAD)*17).toFixed(1)}L${ex.toFixed(1)},${ey.toFixed(1)}"/>${kopf(ex,ey,a)}<text x="50" y="50" text-anchor="middle" font-size="18" font-weight="700" fill="currentColor">${h.nr||''}</text>`;
  }else{
    const a=Math.max(-150,Math.min(150,h.w??ART[h.art][1])),x=50+Math.sin(a*RAD)*30,y=56-Math.cos(a*RAD)*30;
    inner=`<path ${st} d="M50,92V56L${x.toFixed(1)},${y.toFixed(1)}"/>${kopf(x,y,a)}`;
  }
  return `<svg viewBox="0 0 100 100">${inner}</svg>`;
}
const PFEIL_ICH='<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#2f7bf5" stroke="#fff" stroke-width="3"/><path d="M20,7L29,28L20,23L11,28z" fill="#fff"/></svg>';

/* ---------- Karte ---------- */
const linie=pts=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:pts.map(p=>[p[1],p[0]])}});
const punkt=q=>({type:'Feature',properties:{},geometry:{type:'Point',coordinates:[q[1],q[0]]}});
const LEER={type:'FeatureCollection',features:[]};
async function karteStarten(){
  if(K)return;
  try{
    await window.rpMapLibre();
    const st=window.rpKartenStil?.()||{version:8,sources:{},layers:[]};
    // Online-Karte darunter: außerhalb der Offline-Regionen und solange keine geladen ist
    st.sources.osm={type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'};
    st.layers.unshift({id:'osm',type:'raster',source:'osm'});
    st.sources.strecke={type:'geojson',data:linie(D.t.pts)};
    st.sources.erledigt={type:'geojson',data:LEER};
    st.sources.abzweig={type:'geojson',data:LEER};
    st.layers.push(
      {id:'strecke-rand',type:'line',source:'strecke',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#fff','line-width':11}},
      {id:'strecke',type:'line',source:'strecke',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#1f6f4a','line-width':7,'line-opacity':.9}},
      {id:'erledigt',type:'line',source:'erledigt',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#8a948e','line-width':7}},
      {id:'abzweig',type:'circle',source:'abzweig',paint:{'circle-radius':9,'circle-color':'#fff','circle-stroke-color':'#1f6f4a','circle-stroke-width':4}});
    const q=C.me||D.t.pts[0];
    K=new maplibregl.Map({container:'ckkarte',style:st,center:[q[1],q[0]],zoom:C.zoom,dragRotate:false,pitchWithRotate:false,touchPitch:false,attributionControl:{compact:true},fadeDuration:0});
    K.touchZoomRotate.disableRotation();
    K.on('error',e=>console.warn('Cockpit-Karte:',e.error?.message||e));
    K.on('dragstart',()=>{C.folgen=false;$('#ckfolgen').hidden=false;clearTimeout(folgenTimer);folgenTimer=setTimeout(folgen,20000)});
    const el=document.createElement('div');el.className='ck-ich';el.innerHTML=PFEIL_ICH;
    ich=new maplibregl.Marker({element:el,rotationAlignment:'map',pitchAlignment:'map'}).setLngLat([q[1],q[0]]);
    K.on('load',()=>{kGeladen=true;erledigtKm=-1;kartePflegen(true)});
    window.rpCockpitKarte=K;
  }catch(e){console.warn('Cockpit-Karte nicht verfügbar:',e);$('#ckkarte').innerHTML='<p class="mut" style="padding:20px">Die Karte kann auf diesem Gerät nicht angezeigt werden.</p>'}
}
function folgen(){C.folgen=true;$('#ckfolgen').hidden=true;kartePflegen(true)}
function karteSchliessen(){if(K){K.remove();K=null;ich=null;kGeladen=ichDrauf=false;kamera='';pois.clear();poiKm=null}}
// Kartenausschnitt, eigene Position, erledigter Teil, nächster Abzweig, Orte in der Nähe
function kartePflegen(sofort){
  if(!K||!kGeladen)return;
  const h=(K.getContainer().clientHeight||400);
  if(C.me){
    ich.setLngLat([C.me[1],C.me[0]]).setRotation(C.kurs??0);if(!ichDrauf){ich.addTo(K);ichDrauf=true}
    const k=[C.me,C.kurs,C.zoom,C.nord,h].join();
    if(C.folgen&&(sofort||k!==kamera)){kamera=k;K.easeTo({center:[C.me[1],C.me[0]],bearing:C.nord?0:(C.kurs??K.getBearing()),zoom:C.zoom,padding:{top:Math.round(h*.38),bottom:0,left:0,right:0},duration:sofort?0:900,easing:x=>x})}
  }else if(C.folgen&&sofort){const q=D.t.pts[0];K.jumpTo({center:[q[1],q[0]],zoom:C.zoom})}
  if(C.km!=null&&Math.abs(C.km-erledigtKm)>0.02){
    erledigtKm=C.km;
    const i=idxBei(D.t,C.km);
    K.getSource('erledigt')?.setData(C.km>0.01?linie([...D.t.pts.slice(0,i+1),punktBei(C.km)]):LEER);
  }
  const n=naechsteHinweise()[0];
  K.getSource('abzweig')?.setData(n&&n.art!=='Z'?punkt(n.q):LEER);
  // Orte 0,5 km zurück bis 5 km voraus
  const km=C.km??0;
  if(poiKm==null||Math.abs(km-poiKm)>0.5){
    poiKm=km;const soll=new Set();
    for(const p of S.pois){
      if(!an(p.c)||p.km<km-0.5||p.km>km+5)continue;soll.add(p);
      if(!pois.has(p)){const el=document.createElement('div');el.className='ck-mk';el.style.setProperty('--c',CAT[p.c].c);el.textContent=CAT[p.c].e;el.title=label(p);
        pois.set(p,new maplibregl.Marker({element:el}).setLngLat([p.lon,p.lat]).addTo(K))}
    }
    for(const [p,m] of pois)if(!soll.has(p)){m.remove();pois.delete(p)}
  }
}

/* ---------- Anzeige ---------- */
const fmtStd=ms=>{const m=Math.max(0,Math.round(ms/6e4));return `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`};
const fmtDauer=ms=>{const m=Math.max(0,Math.round(ms/6e4));return m<60?`${m} min`:`${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')}`};
const fmtWeg=km=>km<1?`${Math.max(0,Math.round(km*100)*10)} m`:fmtKm(km)+' km';
const zahl=(v,s=1)=>v.toLocaleString('de-DE',{minimumFractionDigits:s,maximumFractionDigits:s});
function naechsteHinweise(){
  const km=C.km??0;
  return D.hinw.filter(h=>h.km>km+0.004);
}
function zeichnen(){if(zeichnenAn)return;zeichnenAn=true;requestAnimationFrame(()=>{zeichnenAn=false;if(C.offen)anzeigen()})}
function anzeigen(){
  const t=D.t,box=$('#ckabzw');
  // Abzweig oder Weg zurück zur Strecke
  if(C.fehler&&!C.me){box.className='ck-abzw warte';$('#ckpf').innerHTML='';$('#ckad').textContent='📍';$('#ckat').textContent=C.fehler;$('#ckdann').textContent=''}
  else if(!C.me){box.className='ck-abzw warte';$('#ckpf').innerHTML='';$('#ckad').textContent='📍';$('#ckat').textContent='Suche GPS …';$('#ckdann').textContent='Unter freiem Himmel geht es schneller.'}
  else if(C.ab){
    const ziel=punktBei(C.weg.km),rel=C.kurs!=null?winkel(kurs(C.me,ziel)-C.kurs):winkel(kurs(C.me,ziel));
    box.className='ck-abzw ab';$('#ckpf').innerHTML=pfeil({art:'X',w:rel});
    $('#ckad').textContent=fmtWeg(C.weg.d);$('#ckat').textContent=C.weg.d>1?'Strecke liegt in dieser Richtung':'Zurück zur Strecke';
    $('#ckdann').textContent=C.weg.d>1?`Nächster Punkt bei km ${fmtKm(C.weg.km)}`:'Du bist von der Strecke abgekommen.';
  }else{
    const [n,m]=naechsteHinweise();
    box.className='ck-abzw';
    if(!n){$('#ckpf').innerHTML=pfeil({art:'Z'});$('#ckad').textContent='🏁';$('#ckat').textContent='Ziel erreicht';$('#ckdann').textContent=`${zahl(F.km)} km in ${fmtStd(F.zeit)} h`}
    else{
    $('#ckpf').innerHTML=pfeil(n);
    $('#ckad').textContent=fmtWeg(n.km-C.km);
    $('#ckat').textContent=n.art==='K'?`Kreisverkehr${n.nr?`, ${n.nr}. Ausfahrt`:''}`:ART[n.art][0];
    $('#ckdann').textContent=m&&m.km-n.km<0.3?`dann ${m.art==='K'?'Kreisverkehr':ART[m.art][0]} nach ${fmtWeg(m.km-n.km)}`:'';
    }
  }
  // Werte
  const km=C.km??0,rest=Math.max(0,t.km-km)+(C.ab?C.weg.d:0);
  const v=C.me&&jetzt()-C.vZeit<10e3?C.v:0;
  $('#cktempo').innerHTML=`${zahl(v)}<small>km/h</small>`;
  $('#ckschnitt').textContent=F.zeit>6e4?`Ø ${zahl(F.km/(F.zeit/36e5))} km/h`:'Ø –';
  $('#ckrest').innerHTML=`${zahl(rest)}<small>km</small>`;
  $('#ckgef').textContent=`gefahren ${zahl(F.km)} km`;
  const ziel=ankunft(t.km)+(C.ab?C.weg.d/S.speed*36e5:0);
  $('#ckan').textContent=C.me&&C.km!=null?hm(new Date(ziel)):'–';
  $('#ckdauer').textContent=C.me&&C.km!=null?`noch ${fmtDauer(ziel-jetzt())}`:'';
  if(D.hatHoehe){
    $('#ckhm').innerHTML=`${Math.round(hoch(t.km)-hoch(km)).toLocaleString('de-DE')}<small>Hm</small>`;
    const a=Math.max(0,km-0.05),b=Math.min(t.km,km+0.15),g=b>a?(punktBei(b)[2]-punktBei(a)[2])/((b-a)*10):0;
    $('#cksteig').textContent=`jetzt ${g>=0.5?'↗':g<=-0.5?'↘':'→'} ${Math.round(Math.abs(g))} %`;
  }else{$('#ckhm').textContent='–';$('#cksteig').textContent='keine Höhen'}
  $('#ckzeit').textContent=fmtStd(F.zeit);
  $('#ckpause').textContent=`Pause ${fmtStd(F.pause)}`;
  $('#ckuhr').textContent=hm(new Date(jetzt()));
  $('#ckakku').textContent=C.akku>=0?`🔋 ${C.akku} %`:'';
  hoehenVorschau(km);pausen(km);sonne(ziel);
  $('#cksim').hidden=!C.sim;if(C.sim)$('#cksim').textContent=`PROBEFAHRT ×${C.sim.f}`;
  $('#ckprobe').textContent=C.sim?'■ Probe beenden':'▶ Probefahrt';
  kartePflegen(false);
}
// Höhen der nächsten 5 km (300 m zurück)
function hoehenVorschau(km){
  const el=$('#ckhp');
  if(!D.hatHoehe){el.hidden=true;return}
  el.hidden=false;
  const a=Math.max(0,km-0.3),b=Math.min(D.t.km,a+5.3);if(b<=a){el.innerHTML='';return}
  const W=300,H=58,N=120,ys=[];for(let i=0;i<=N;i++)ys.push(punktBei(a+(b-a)*i/N)[2]);
  let lo=Math.min(...ys),hi=Math.max(...ys);if(hi-lo<30){const m=(hi+lo)/2;lo=m-15;hi=m+15}
  const y=v=>(H-2-(v-lo)/(hi-lo)*(H-14)).toFixed(1),x=i=>(i/N*W).toFixed(1);
  const d=ys.map((v,i)=>(i?'L':'M')+x(i)+','+y(v)).join(''),px=((km-a)/(b-a)*W).toFixed(1);
  el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}L${W},${H}L0,${H}Z" fill="var(--acc)" opacity=".22"/><path d="${d}" fill="none" stroke="var(--acc)" stroke-width="2" vector-effect="non-scaling-stroke"/><line x1="${px}" x2="${px}" y1="0" y2="${H}" stroke="#2f7bf5" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><span style="left:4px">${Math.round(hi)} m</span><span style="right:4px">+${fmtKm(b-km)} km</span>`;
}
// Nächster Ort je Art, sortiert nach Entfernung – mit Öffnungszeit bei Ankunft
function pausen(km){
  const naechst={};for(const p of S.pois)if(an(p.c)&&p.km>=km-0.05&&!naechst[p.c])naechst[p.c]=p;
  const l=Object.values(naechst).sort((a,b)=>a.km-b.km).slice(0,5);
  $('#ckpausen').innerHTML=l.length?l.map(p=>{const hr=hoursAt(p,ankunft(p.km));
    return `<span class="ck-p" title="${esc(label(p))}"><span aria-hidden="true">${CAT[p.c].e}</span><b>${fmtWeg(Math.max(0,p.km-km))}</b>${hr&&hr.cls?` <span class="${hr.cls}">${hr.open?'offen':'zu'}</span>`:''}</span>`}).join('')
    :`<span class="mut small" style="align-self:center">${S.pois.length?'Keine Orte mehr bis zum Ziel.':'Keine Orte geladen.'}</span>`;
}

/* ---------- Sonnenuntergang (NOAA, vereinfachte Sonnengleichung) ---------- */
function sonnenuntergang(lat,lon,ms){
  const d=new Date(ms),mittag=new Date(d.getFullYear(),d.getMonth(),d.getDate(),12).getTime();
  const n=Math.round(mittag/864e5+2440587.5-2451545+0.0008),J=n-lon/360;
  const M=(357.5291+0.98560028*J)%360,Mr=M*RAD,Cc=1.9148*Math.sin(Mr)+0.02*Math.sin(2*Mr)+0.0003*Math.sin(3*Mr);
  const l=((M+Cc+282.9372)%360)*RAD,tr=2451545+J+0.0053*Math.sin(Mr)-0.0069*Math.sin(2*l);
  const dek=Math.asin(Math.sin(l)*Math.sin(23.4397*RAD)),cw=(Math.sin(-0.833*RAD)-Math.sin(lat*RAD)*Math.sin(dek))/(Math.cos(lat*RAD)*Math.cos(dek));
  if(cw<-1||cw>1)return null; // Polartag oder -nacht
  return (tr+Math.acos(cw)/RAD/360-2440587.5)*864e5;
}
window.rpSonnenuntergang=sonnenuntergang;
function sonne(ziel){
  const q=C.me||D.t.pts[0],su=sonnenuntergang(q[0],q[1],jetzt()),el=$('#cksonne');
  if(su==null){el.textContent='';return}
  const z=D.t.pts[D.t.pts.length-1],suZiel=sonnenuntergang(z[0],z[1],ziel);
  if(jetzt()>su){el.innerHTML=`<span class="warn">🌙 Dunkel seit ${hm(new Date(su))} – Licht an!</span>`;return}
  if(C.me&&C.km!=null&&suZiel&&ziel>suZiel){el.innerHTML=`<span class="warn">🌇 ${hm(new Date(suZiel))} – Ankunft erst danach, Licht dabei?</span>`;return}
  el.textContent=`🌇 Sonnenuntergang ${hm(new Date(su))}`;
}

/* ---------- Position (GPS oder Probefahrt) ---------- */
// p: {lat, lon, v (m/s oder null), kurs (Grad oder null), gen (Genauigkeit in m), t (ms)}
function position(p){
  if(!C.offen)return;
  const q=[p.lat,p.lon],now=p.t??jetzt(),alt=C.letzte;
  C.fehler='';
  if(p.gen!=null&&p.gen>100&&C.me){zeichnen();return} // zu ungenau
  let v=p.v!=null&&p.v>=0?p.v*3.6:null,d=0;
  if(alt){
    const dt=Math.max(0,now-alt.t);d=dist(alt.q,q);
    if(v==null&&dt>0)v=d/(dt/36e5);
    // Fahrzeit nur in Bewegung (ab 3 km/h); lange Lücken zählen als Pause
    if(dt>0&&dt<60e3&&v>=3&&d<0.5){F.km+=d;F.zeit+=dt}else F.pause+=dt;
    if(d>0.008&&(p.kurs==null||v<5))C.kurs=kurs(alt.q,q);
  }
  if(p.kurs!=null&&isFinite(p.kurs)&&(v??0)>=5)C.kurs=p.kurs;
  C.v=v==null?0:C.v&&now-C.vZeit<5e3?C.v*.4+v*.6:v;C.vZeit=now;
  C.me=q;C.gen=p.gen;C.letzte={q,t:now};F.letzter=now;
  const r=aufStrecke(q,C.km);C.weg=r;
  const grenze=Math.max(0.05,Math.min(0.1,(p.gen||10)*1.5/1000));
  if(r.d>grenze){if(++C.abN>=2||r.d>0.15){if(!C.ab){C.ab=true;if(C.km!=null&&!C.sim)A.vibrieren?.('400,200,400')}}}
  else if(r.d<0.035){C.ab=false;C.abN=0}
  if(!C.ab||r.d<0.3){C.km=r.km;if(F.kmStart==null)F.kmStart=r.km}
  // Auf der Strecke: Kurs der Strecke ist ruhiger als der aus dem GPS
  if(!C.ab&&(v??0)>=2&&C.km!=null){const a=punktBei(Math.max(0,C.km-0.01)),b=punktBei(Math.min(D.t.km,C.km+0.03));if(dist(a,b)>0.01)C.kurs=kurs(a,b)}
  fahrtSichern(false);
  zeichnen();
}
function gpsStarten(){
  if(watch!=null||!('geolocation' in navigator))return;
  watch=navigator.geolocation.watchPosition(pos=>{if(!C.sim)position({lat:pos.coords.latitude,lon:pos.coords.longitude,v:pos.coords.speed,kurs:pos.coords.heading,gen:pos.coords.accuracy,t:Date.now()})},
    e=>{C.fehler=e.code===1?'Keine Berechtigung für den Standort.':'GPS nicht verfügbar.';zeichnen()},{enableHighAccuracy:true,maximumAge:0,timeout:30000});
}
function gpsStoppen(){if(watch!=null)navigator.geolocation.clearWatch(watch);watch=null}

/* ---------- Probefahrt: Strecke im Zeitraffer, bergauf langsamer ---------- */
const STUFEN=[10,30,1];
function probe(){
  if(C.sim){probeEnde();return}
  const f=STUFEN[0];
  C.sim={f,vor:0,km:Math.max(0,C.km??0),fahrt:F,zustand:{km:C.km,me:C.me,letzte:C.letzte,ab:C.ab}};
  F=neueFahrt();C.letzte=null;C.km=null;C.me=null;C.ab=false;C.abN=0;
  C.sim.timer=setInterval(probeSchritt,1000);probeSchritt();
}
function probeSchritt(){
  const s=C.sim;if(!s)return;
  s.vor+=(s.f-1)*1000;
  const a=Math.max(0,s.km-0.05),b=Math.min(D.t.km,s.km+0.05),g=b>a&&D.hatHoehe?(punktBei(b)[2]-punktBei(a)[2])/((b-a)*1000):0;
  const kmh=Math.min(45,Math.max(7,S.speed*(1-g*8)));
  s.km=Math.min(D.t.km,s.km+kmh*s.f/3600);
  const q=punktBei(s.km),k=kurs(punktBei(Math.max(0,s.km-0.02)),punktBei(Math.min(D.t.km,s.km+0.02)));
  position({lat:q[0],lon:q[1],v:kmh/3.6,kurs:k,gen:5,t:jetzt()});
  if(s.km>=D.t.km)clearInterval(s.timer);
}
function probeEnde(){
  const s=C.sim;if(!s)return;
  clearInterval(s.timer);C.sim=null;F=s.fahrt;Object.assign(C,s.zustand);
  zeichnen();
}
function probeStufe(){if(!C.sim)return;const i=STUFEN.indexOf(C.sim.f);C.sim.f=STUFEN[(i+1)%STUFEN.length];zeichnen()}

/* ---------- Öffnen und schließen ---------- */
function oeffnen(){
  const t=S.track;if(!t)return;
  if(!D||D.t!==t){vorbereiten(t);C.km=null;C.me=null;C.letzte=null;C.ab=false;C.abN=0;karteSchliessen()}
  fahrtLaden();
  C.offen=true;$('#ck').hidden=false;document.body.classList.add('cockpit');
  $('#ckgesch').hidden=!D.geschaetzt;
  LS.set('ckoffen',t.id);
  A.wachHalten(true);
  gpsStarten();akku();
  clearInterval(uhr);uhr=setInterval(()=>{akkuZaehler++;if(akkuZaehler%60===0)akku();zeichnen()},1000);
  karteStarten().then(()=>{K?.resize();kartePflegen(true)});
  anzeigen();
}
function schliessen(){
  if(!C.offen)return;
  probeEnde();
  C.offen=false;$('#ck').hidden=true;document.body.classList.remove('cockpit');
  LS.set('ckoffen',null);fahrtSichern(true);
  gpsStoppen();clearInterval(uhr);uhr=null;
  A.wachHalten(!!S.live);
}
let akkuZaehler=0;
function akku(){
  let p=-1;try{p=A.akku?A.akku():-1}catch{}
  if(p>=0){C.akku=p;return}
  navigator.getBattery?.().then(b=>{C.akku=Math.round(b.level*100)}).catch(()=>{});
}

$('#ckzu').onclick=schliessen;
$('#ckplus').onclick=()=>{C.zoom=Math.min(19,C.zoom+1);LS.set('ckzoom',C.zoom);K?.easeTo({zoom:C.zoom,duration:200})};
$('#ckminus').onclick=()=>{C.zoom=Math.max(11,C.zoom-1);LS.set('ckzoom',C.zoom);K?.easeTo({zoom:C.zoom,duration:200})};
$('#cknord').onclick=()=>{C.nord=!C.nord;LS.set('cknord',C.nord);$('#cknord').setAttribute('aria-pressed',C.nord);kartePflegen(true)};
$('#ckfolgen').onclick=folgen;
$('#ckprobe').onclick=probe;
$('#cksim').onclick=probeStufe;
$('#ckneu').onclick=()=>{if(C.sim||!confirm('Fahrzeit, Pausen und gefahrene Kilometer auf null setzen?'))return;F=neueFahrt();F.kmStart=C.km;fahrtSichern(true);zeichnen()};
$('#cknord').setAttribute('aria-pressed',C.nord);

// Nach einem Neustart der App (Android beendet sie im Hintergrund manchmal) das Cockpit wieder öffnen
let wiederGeprueft=false;
function wiederOeffnen(){
  if(wiederGeprueft||!S.track)return;wiederGeprueft=true;
  const f=LS.get('fahrt',null);
  if(LS.get('ckoffen',null)===S.track.id&&f?.id===S.track.id&&Date.now()-f.letzter<30*6e4)oeffnen();
}
// Knopf unter der Zusammenfassung der Strecke
const vorher=window.rpNachRender;
window.rpNachRender=()=>{
  vorher?.();
  if(!wiederGeprueft&&S.track){setTimeout(wiederOeffnen,0)}
  if(S.track&&!zuFuss()&&!$('#ckstart'))$('#sum').insertAdjacentHTML('beforeend','<div style="margin-top:8px"><button type="button" class="primary" id="ckstart">🚴 Losfahren (Cockpit)</button></div>');
  if(C.offen&&D&&S.track!==D.t)schliessen();
  else if(C.offen)zeichnen();
};
$('#sum').addEventListener('click',e=>{if(e.target.closest('#ckstart'))oeffnen()});
// Zurück-Taste: Cockpit schließen
const zurueck=window.rpZurueck;
window.rpZurueck=()=>{if(C.offen){schliessen();return true}return zurueck?zurueck():false};

window.rpCockpit={oeffnen,schliessen,position,probe,probeEnde,probeSchritt,C,hinweise:()=>D?.hinw||[],fahrt:()=>F};
if(S.track)window.rpNachRender();
})();
