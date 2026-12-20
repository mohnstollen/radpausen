// Strecke aus der Android-App (android/) per Bluetooth an den iGPSPORT BSC300 senden. Die WebView
// kann kein Web Bluetooth; deshalb baut und sendet die App selbst (Bsc300Sender.kt, kern/Bsc300.kt –
// dieselben Bytes wie bsc300.html). Hier nur Knopf, Dialog und Fortschritt.
//
// Nur geladen, wenn die App die Brücke window.RadpausenAndroid bereitstellt (siehe index.html).
// Nutzt die Helfer aus index.html: $, esc, S, CAT, label, fmtKm.
'use strict';
(()=>{
const A=window.RadpausenAndroid;
if(!A||!A.bsc300Senden)return;
let laeuft=false;

document.head.insertAdjacentHTML('beforeend',`<style>
#bscdlg input[type=text]{width:100%;background:var(--chip);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;color:inherit}
#bscdlg label.bscw{display:flex;gap:8px;align-items:center;margin-top:10px;font-size:14px}
#bscdlg label.bscw input{accent-color:var(--acc);width:18px;height:18px;flex:none}
#bscstand{margin-top:12px;font-size:14px;min-height:1.4em}
#bscstand.ok{color:var(--ok);font-weight:600}
#bscstand.err{color:var(--bad)}
#bscfort{width:100%;margin-top:8px;accent-color:var(--acc)}
#bscdlg .dlg-foot{gap:8px}
</style>`);
document.body.insertAdjacentHTML('beforeend',`<dialog id="bscdlg"><form method="dialog">
  <h2>An BSC300 senden</h2>
  <label class="small mut" for="bscname">Name auf dem Gerät</label>
  <input type="text" id="bscname" maxlength="50" autocomplete="off">
  <p class="small mut" id="bscinfo" style="margin:6px 0 0"></p>
  <label class="bscw" id="bscwz"><input type="checkbox" id="bscwp"> <span id="bscwt"></span></label>
  <p class="small mut" style="margin:10px 0 0">Den BSC300 einschalten und neben das Handy legen. Die iGPSPORT-App darf nicht gerade mit ihm verbunden sein.</p>
  <div id="bscstand" role="status" aria-live="polite"></div>
  <progress id="bscfort" max="1" value="0" hidden></progress>
  <div class="dlg-foot"><button type="button" class="primary" id="bscok">Senden</button><button type="button" class="ghost" id="bscabbr" style="order:-1">Schließen</button></div>
</form></dialog>`);

const sichtbar=()=>S.pois.filter(p=>S.cats[p.c]);
function stand(text,art){const el=$('#bscstand');el.textContent=text||'';el.className=art||''}
function knoepfe(){
  $('#bscok').disabled=laeuft;$('#bscname').disabled=$('#bscwp').disabled=laeuft;
  $('#bscabbr').textContent=laeuft?'Abbrechen':'Schließen';
}
function oeffnen(){
  const t=S.track;if(!t)return;
  if(!laeuft){
    $('#bscname').value=t.name;
    const n=sichtbar().length;
    $('#bscwz').hidden=!n;$('#bscwp').checked=false;
    $('#bscwt').textContent=`${n} angezeigte Orte als Wegpunkte mitsenden (Versuch – ob der BSC300 sie zeigt, ist offen)`;
    stand('');$('#bscfort').hidden=true;
  }
  $('#bscinfo').textContent=`${fmtKm(t.km)} km${t.up?` · ${t.up.toLocaleString('de-DE')} Hm`:''} · ${t.pts.length.toLocaleString('de-DE')} Punkte`;
  let b={bluetooth:true};try{b=JSON.parse(A.bsc300())}catch{}
  if(b.laeuft&&!laeuft){laeuft=true;stand('Es wird gerade gesendet …')}
  if(!b.bluetooth&&!laeuft){stand('Dieses Handy hat kein Bluetooth Low Energy.','err');$('#bscok').disabled=true}else knoepfe();
  $('#bscdlg').showModal();
}
function senden(){
  const t=S.track;if(!t||laeuft)return;
  const auftrag={name:$('#bscname').value.trim()||t.name,
    punkte:t.pts.map(p=>[+p[0].toFixed(6),+p[1].toFixed(6),isFinite(p[2])?Math.round(p[2]*10)/10:null])};
  if($('#bscwp').checked)auftrag.wegpunkte=sichtbar().slice(0,200).map(p=>[p.lat,p.lon,[...`${CAT[p.c].e} ${label(p)}`].slice(0,40).join("")]);
  const f=A.bsc300Senden(JSON.stringify(auftrag));
  if(f){stand(f,'err');return}
  laeuft=true;knoepfe();stand('Starte …');$('#bscfort').hidden=true;
}
// Fortschritt aus der App: {phase:'suche|verbinde|sende|warte|fertig|fehler', text, anteil}
window.rpBsc300=m=>{
  if(!m)return;
  const ende=m.phase==='fertig'||m.phase==='fehler';
  if(ende)laeuft=false;
  stand((m.phase==='fertig'?'✅ ':m.phase==='fehler'?'⚠️ ':'')+m.text,m.phase==='fertig'?'ok':m.phase==='fehler'?'err':'');
  const p=$('#bscfort');
  if(m.anteil!=null&&!ende){p.hidden=false;p.value=m.anteil}else if(ende||m.phase==='suche')p.hidden=m.phase!=='fertig';
  if(m.phase==='fertig')p.value=1;
  knoepfe();
  // Ergebnis zeigen, auch wenn der Dialog während der Übertragung geschlossen wurde
  if(ende&&!$('#bscdlg').open)$('#bscdlg').showModal();
};
$('#bscok').onclick=senden;
$('#bscabbr').onclick=()=>{if(laeuft)A.bsc300Abbrechen();else $('#bscdlg').close()};
// Zurück-Taste oder Esc schließen nur den Dialog, die Übertragung läuft weiter

// Knopf unter der Zusammenfassung der Strecke
const vorher=window.rpNachRender;
window.rpNachRender=()=>{
  vorher?.();
  if(S.track&&!zuFuss()&&!$('#bscsend'))$('#sum').insertAdjacentHTML('beforeend','<div style="margin-top:8px"><button type="button" class="ghost" id="bscsend">🚲 An BSC300 senden</button></div>');
};
$('#sum').addEventListener('click',e=>{if(e.target.closest('#bscsend'))oeffnen()});
// In den Einstellungen statt der Browser-Seite (Web Bluetooth) den Dialog der App
const link=document.querySelector('#dlg a[href="bsc300.html"]');
if(link){
  link.textContent='Strecke per Bluetooth an den iGPSPORT BSC300 senden';
  link.addEventListener('click',e=>{
    e.preventDefault();
    if(!S.track){alert('Öffne zuerst eine Strecke oder plane eine Route.');return}
    $('#dlg').close();oeffnen();
  });
}
window.rpBsc300Oeffnen=oeffnen;
if(S.track)window.rpNachRender();
})();
