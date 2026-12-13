// App-Update der Android-App (android/): fragt bei GitHub nach dem neuesten Release „app-1.<Nr>“
// mit radpausen.apk, zeigt die Änderungen und lässt die App die APK laden und installieren
// (Aktualisierung.kt). Automatisch höchstens einmal am Tag, von Hand in den Einstellungen.
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html).
// Nutzt die Helfer aus index.html: $, esc, LS, APP.
'use strict';
(()=>{
const A=window.RadpausenAndroid;
if(!A||!A.updateLaden||!APP?.repo)return;
const TAG=/^app-1\.(\d+)$/,TAG_MS=864e5;
let neu=null,laeuft=false;

document.head.insertAdjacentHTML('beforeend',`<style>
#updstand{margin-top:12px;font-size:14px;min-height:1.4em}
#updstand.err{color:var(--bad)}
#updfort{width:100%;margin-top:8px;accent-color:var(--acc)}
#updlist{margin:6px 0 0;padding-left:20px;font-size:14px;max-height:40vh;overflow:auto}
#upddlg .dlg-foot{gap:8px}
#updhinweis{position:fixed;left:12px;right:12px;bottom:64px;z-index:1200;display:flex;gap:10px;align-items:center;
  background:var(--card,#fff);border:1px solid var(--line);border-radius:12px;padding:10px 12px;box-shadow:0 4px 16px #0003;font-size:14px}
#updhinweis span{flex:1}
</style>`);
document.body.insertAdjacentHTML('beforeend',`<dialog id="upddlg"><form method="dialog">
  <h2 id="updtitel">Neue Version</h2>
  <p class="small mut" id="updinfo" style="margin:0"></p>
  <ul id="updlist"></ul>
  <div id="updstand" role="status" aria-live="polite"></div>
  <progress id="updfort" max="1" value="0" hidden></progress>
  <div class="dlg-foot"><button type="button" class="primary" id="updok">Jetzt aktualisieren</button><button type="button" class="ghost" id="updspaeter" style="order:-1">Später</button></div>
</form></dialog>`);
// Einstellungen: Abschnitt „App“ vor „Ortsdaten“
document.querySelector('#datainfo').previousElementSibling.insertAdjacentHTML('beforebegin',`<div id="usec">
  <h3>App</h3>
  <p class="small mut" id="uinfo" style="margin:0 0 6px"></p>
  <button type="button" class="ghost" id="usuche">Nach Updates suchen</button>
</div>`);

const fmt=iso=>{try{return new Date(iso).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'})}catch{return ''}};
function info(text){$('#uinfo').textContent=`Installiert: Version ${APP.version}.${text?' '+text:''}`}
info('');

/** Neuestes App-Release: {nr, version, url, sha256, bytes, datum, aenderungen:[…]} oder null */
async function neuestes(){
  const r=await fetch(`https://api.github.com/repos/${APP.repo}/releases?per_page=30`,{cache:'no-cache',headers:{accept:'application/vnd.github+json'}});
  if(!r.ok)throw new Error('HTTP '+r.status);
  let best=null;
  for(const x of await r.json()){
    const m=TAG.exec(x.tag_name||'');if(!m||x.draft||x.prerelease)continue;
    const a=(x.assets||[]).find(a=>a.name==='radpausen.apk');if(!a)continue;
    if(best&&best.nr>=+m[1])continue;
    best={nr:+m[1],version:'1.'+m[1],url:a.browser_download_url,bytes:a.size||0,datum:x.published_at,
      sha256:/^sha256:[0-9a-f]{64}$/i.test(a.digest||'')?a.digest.slice(7):'',
      aenderungen:String(x.body||'').split(/\r?\n/).filter(l=>/^\s*[-*] /.test(l)).map(l=>l.replace(/^\s*[-*] /,'').trim())};
  }
  return best;
}

/** manuell: Ergebnis immer zeigen; sonst nur, wenn es eine neue, nicht weggeklickte Version gibt */
async function pruefen(manuell){
  if(laeuft)return;
  if(manuell){info('Suche …');$('#usuche').disabled=true}
  try{
    const r=await neuestes();
    LS.set('upd.t',Date.now());
    if(!r||r.nr<=APP.nr){neu=null;hinweisWeg();info(r?'Das ist die neueste Version.':'Noch keine Version veröffentlicht.');return}
    neu=r;
    info(`Neu: Version ${r.version}.`);
    if(manuell)zeigen();
    else if(LS.get('upd.spaeter',0)!==r.nr)hinweis();
  }catch{
    if(manuell)info('Keine Verbindung zu GitHub – bitte später noch einmal versuchen.');
  }finally{$('#usuche').disabled=false}
}

function hinweis(){
  if($('#updhinweis')||!neu)return;
  document.body.insertAdjacentHTML('beforeend',`<div id="updhinweis" role="status"><span>⬆️ Radpausen ${esc(neu.version)} ist da.</span>
    <button type="button" class="primary" id="updansehen">Ansehen</button><button type="button" class="ghost" id="updweg" aria-label="Später">✕</button></div>`);
  $('#updansehen').onclick=()=>{hinweisWeg();zeigen()};
  $('#updweg').onclick=()=>{LS.set('upd.spaeter',neu.nr);hinweisWeg()};
}
function hinweisWeg(){$('#updhinweis')?.remove()}

function stand(text,art){const el=$('#updstand');el.textContent=text||'';el.className=art||''}
function knoepfe(){$('#updok').disabled=laeuft||!neu;$('#updspaeter').textContent=laeuft?'Abbrechen':'Später'}
function zeigen(){
  const d=$('#upddlg');
  if(!laeuft){
    if(neu){
      $('#updtitel').textContent=`Radpausen ${neu.version}`;
      $('#updinfo').textContent=`Installiert ist ${APP.version}.${neu.datum?` Veröffentlicht am ${fmt(neu.datum)}`:''}${neu.bytes?` · ${Math.max(1,Math.round(neu.bytes/2**20))} MB`:''}.`
        +(neu.aenderungen.length?' Neu:':'');
      $('#updlist').innerHTML=neu.aenderungen.slice(0,30).map(l=>`<li>${esc(l)}</li>`).join('');
    }
    stand(APP.debug?'Hinweis: Dies ist eine Test-Version (Debug). Android kann sie nicht mit der veröffentlichten Version überschreiben.':'',APP.debug?'err':'');
    $('#updfort').hidden=true;
  }
  knoepfe();
  if(document.querySelector('#dlg[open]'))$('#dlg').close();
  if(!d.open)d.showModal();
}
function laden(){
  if(!neu||laeuft)return;
  const f=A.updateLaden(JSON.stringify({url:neu.url,sha256:neu.sha256,nr:neu.nr}));
  if(f){stand(f,'err');return}
  laeuft=true;knoepfe();stand('Verbinde …');
}
// Fortschritt aus der App: {phase:'laden|installieren|fehler', text, anteil}
window.rpUpdate=m=>{
  if(!m)return;
  const ende=m.phase==='installieren'||m.phase==='fehler';
  if(ende)laeuft=false;
  stand((m.phase==='fehler'?'⚠️ ':'')+m.text+(m.phase==='installieren'?' – bitte im Fenster von Android bestätigen.':''),m.phase==='fehler'?'err':'');
  const p=$('#updfort');
  p.hidden=m.phase!=='laden'||m.anteil==null;if(m.anteil!=null)p.value=m.anteil;
  knoepfe();
  if(m.phase==='fehler'&&!$('#upddlg').open)$('#upddlg').showModal();
};
$('#updok').onclick=laden;
$('#updspaeter').onclick=()=>{
  if(laeuft){A.updateAbbrechen();return}
  if(neu)LS.set('upd.spaeter',neu.nr);
  $('#upddlg').close();
};
$('#usuche').onclick=()=>neu?zeigen():pruefen(true);

// Automatisch: kurz nach dem Start, höchstens einmal am Tag (nicht in der Debug-Version)
if(!APP.debug&&Date.now()-LS.get('upd.t',0)>TAG_MS)setTimeout(()=>pruefen(false),5000);
window.rpUpdatePruefen=pruefen;
})();
