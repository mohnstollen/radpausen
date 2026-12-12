// Pfeilnavi – Strecke für das Gerät aufbereiten und per Web Bluetooth senden.
// Format und Bluetooth-Dienst: pfeilnavi/protokoll.md. Läuft im Browser (senden.html) und in Node
// (pfeilnavi/pruefung/bauen.js). Die Android-App kann kein Web Bluetooth (WebView) – dort müsste
// das Senden nach Kotlin, wie beim BSC300.
'use strict';
(function(g){
const RAD=Math.PI/180,R=6371000;
const MAX_PUNKTE=8000,MAX_HINWEISE=1000,KOPF=32;
// Arten wie in cockpit.js (ART) → Nummern im Routenformat (navi.h, enum Art)
const ART=['C','L','R','SL','SR','HL','HR','KL','KR','U','K','Z'];
const SOLLWINKEL={C:0,L:-90,R:90,SL:-40,SR:40,HL:-140,HR:140,KL:-25,KR:25,U:180,K:0,Z:0};

const abstand=(a,b)=>{const dl=(b[0]-a[0])*RAD,dn=(b[1]-a[1])*RAD,x=Math.sin(dl/2)**2+Math.cos(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(x)))};
const kurs=(a,b)=>{const y=Math.sin((b[1]-a[1])*RAD)*Math.cos(b[0]*RAD),x=Math.cos(a[0]*RAD)*Math.sin(b[0]*RAD)-Math.sin(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.cos((b[1]-a[1])*RAD);return (Math.atan2(y,x)/RAD+360)%360};
const winkel=w=>((w%360)+540)%360-180;

/** Meter ab Start je Punkt */
function laengen(p){const s=[0];for(let i=1;i<p.length;i++)s.push(s[i-1]+abstand(p[i-1],p[i]));return s}
function segBei(s,m){let a=0,b=s.length-1;if(m<=0)return 0;if(m>=s[b])return b-1;while(b-a>1){const c=(a+b)>>1;if(s[c]<=m)a=c;else b=c}return a}
function punktBei(p,s,m){const i=segBei(s,m),l=s[i+1]-s[i],u=l>0?Math.min(1,Math.max(0,(m-s[i])/l)):0;return [p[i][0]+(p[i+1][0]-p[i][0])*u,p[i][1]+(p[i+1][1]-p[i][1])*u]}

/** Abzweige aus dem Verlauf schätzen – wie hinweiseGeometrie() in cockpit.js: alle 10 m Kurs auf 30 m davor und danach */
function hinweiseSchaetzen(p,s){
  const L=s[s.length-1],q=[],k=3,out=[];
  for(let d=0;d<=L;d+=10)q.push(punktBei(p,s,d));
  const dw=new Array(q.length).fill(0);
  for(let i=k;i<q.length-k;i++)dw[i]=winkel(kurs(q[i],q[i+k])-kurs(q[i-k],q[i]));
  for(let i=4;i<q.length-4;){
    if(Math.abs(dw[i])<35){i++;continue}
    let j=i,b=i;
    while(j<q.length-k&&Math.abs(dw[j])>=20&&Math.sign(dw[j])===Math.sign(dw[i])){if(Math.abs(dw[j])>Math.abs(dw[b]))b=j;j++}
    const w=dw[b],a=Math.abs(w),l=w<0?'L':'R';
    out.push({m:b*10,art:a>=170?'U':a>=130?'H'+l:a>=60?l:'S'+l,w:Math.round(w),nr:0});
    i=j+1;
  }
  return out;
}

/** Hinweise in Kurzform [lat·1e5, lon·1e5, Art, Winkel, Ausfahrt] (rp.routen, BRouter) der Reihe nach auf die Strecke legen */
function hinweiseAusKurzform(h,p,s){
  const out=[];let von=0;
  for(const [la,lo,art,w,nr] of h){
    const q=[la/1e5,lo/1e5];let best={d:Infinity,m:von};
    for(let i=Math.max(0,segBei(s,von-20));i<p.length-1;i++){
      const kx=Math.cos(q[0]*RAD)*R*RAD,ky=R*RAD;
      const ax=(q[1]-p[i][1])*kx,ay=(q[0]-p[i][0])*ky,sx=(p[i+1][1]-p[i][1])*kx,sy=(p[i+1][0]-p[i][0])*ky,l2=sx*sx+sy*sy;
      const u=l2?Math.min(1,Math.max(0,(ax*sx+ay*sy)/l2)):0,d=Math.hypot(ax-u*sx,ay-u*sy);
      if(d<best.d)best={d,m:s[i]+u*(s[i+1]-s[i])};
      if(best.d<20&&s[i]>best.m+300)break;
    }
    if(best.d>100||!ART.includes(art))continue;
    von=best.m;out.push({m:best.m,art,w,nr:nr||0});
  }
  return out;
}

/** Douglas-Peucker in lokalen Metern; Punkte mit fest[i] bleiben immer */
function vereinfachen(p,fest,tol){
  const kx=Math.cos(p[0][0]*RAD)*R*RAD,ky=R*RAD,x=p.map(a=>a[1]*kx),y=p.map(a=>a[0]*ky);
  const bleibt=new Uint8Array(p.length);bleibt[0]=bleibt[p.length-1]=1;
  fest.forEach((f,i)=>{if(f)bleibt[i]=1});
  const stapel=[];
  for(let a=0,i=1;i<p.length;i++)if(bleibt[i]){stapel.push([a,i]);a=i}
  while(stapel.length){
    const [a,b]=stapel.pop();if(b-a<2)continue;
    // Abstand zum Abschnitt (nicht zur Geraden) – sonst verschwinden Wendepunkte auf derselben Straße
    const sx=x[b]-x[a],sy=y[b]-y[a],l2=sx*sx+sy*sy;let best=-1,bi=-1;
    for(let i=a+1;i<b;i++){
      const u=l2?Math.min(1,Math.max(0,((x[i]-x[a])*sx+(y[i]-y[a])*sy)/l2)):0,d=Math.hypot(x[i]-x[a]-u*sx,y[i]-y[a]-u*sy);
      if(d>best){best=d;bi=i}
    }
    if(best>tol){bleibt[bi]=1;stapel.push([a,bi],[bi,b])}
  }
  return bleibt;
}

/**
 * Route bauen: {name, punkte:[[lat,lon],…], hinweise?:Kurzform, toleranz?} →
 * {bytes:Uint8Array, punkte, hinweise, laenge, geschaetzt}
 */
function bauen({name='',punkte,hinweise=null,toleranz=3}){
  let p=[];
  for(const a of punkte){const q=[+a[0],+a[1]];if(!isFinite(q[0])||!isFinite(q[1]))continue;
    if(!p.length||Math.round(q[0]*1e5)!==Math.round(p[p.length-1][0]*1e5)||Math.round(q[1]*1e5)!==Math.round(p[p.length-1][1]*1e5))p.push(q)}
  if(p.length<2)throw new Error('Die Strecke hat zu wenige Punkte.');
  let s=laengen(p);
  const geschaetzt=!(hinweise&&hinweise.length);
  let h=geschaetzt?hinweiseSchaetzen(p,s):hinweiseAusKurzform(hinweise,p,s);
  h=h.slice(0,MAX_HINWEISE-1);

  // Abzweige als eigene Punkte einfügen, damit sie die Vereinfachung überstehen
  const ins=[],fest=[];let j=0;
  for(let i=0;i<p.length;i++){
    while(j<h.length&&h[j].m<s[i]-3){
      const q=punktBei(p,s,h[j].m);h[j].idx=ins.length;ins.push(q);fest.push(1);j++;
    }
    let f=0;while(j<h.length&&Math.abs(h[j].m-s[i])<=3){h[j].idx=ins.length;f=1;j++}
    ins.push(p[i]);fest.push(f);
  }
  for(;j<h.length;j++)h[j].idx=ins.length-1;
  p=ins;
  h.push({art:'Z',w:0,nr:0,idx:p.length-1});

  // Vereinfachen, bis es passt
  let bleibt,tol=toleranz,n;
  for(;;){bleibt=vereinfachen(p,fest,tol);n=bleibt.reduce((a,b)=>a+b,0);if(n<=MAX_PUNKTE||tol>200)break;tol*=1.5}
  // Ganzzahlig (1e-5 Grad), lange Abschnitte teilen (Differenzen müssen in int16 passen)
  const neu=[],idx=new Int32Array(p.length).fill(-1);
  for(let i=0;i<p.length;i++){
    if(!bleibt[i])continue;
    const q=[Math.round(p[i][0]*1e5),Math.round(p[i][1]*1e5)],v=neu[neu.length-1];
    if(v){
      const t=Math.ceil(Math.max(Math.abs(q[0]-v[0]),Math.abs(q[1]-v[1]))/32000);
      for(let k=1;k<t;k++)neu.push([Math.round(v[0]+(q[0]-v[0])*k/t),Math.round(v[1]+(q[1]-v[1])*k/t)]);
      if(q[0]===v[0]&&q[1]===v[1]){idx[i]=neu.length-1;continue}
    }
    idx[i]=neu.length;neu.push(q);
  }
  if(neu.length>MAX_PUNKTE)throw new Error('Die Strecke ist zu lang für das Gerät.');
  if(neu.length<2)throw new Error('Die Strecke ist zu kurz.');

  const hw=h.map(z=>({idx:idx[z.idx],art:ART.indexOf(z.art),nr:z.nr|0,w:Math.max(-180,Math.min(180,Math.round(z.w??SOLLWINKEL[z.art])))}));
  const len=KOPF+4*(neu.length-1)+6*hw.length+4,b=new Uint8Array(len),dv=new DataView(b.buffer);
  b.set([80,78,86,49]);  // „PNV1“
  dv.setUint16(4,neu.length,true);dv.setUint16(6,hw.length,true);
  dv.setInt32(8,neu[0][0],true);dv.setInt32(12,neu[0][1],true);
  const nb=new TextEncoder().encode(name);let nl=Math.min(16,nb.length);
  while(nl>0&&nl<nb.length&&(nb[nl]&0xC0)===0x80)nl--;  // kein halbes UTF-8-Zeichen
  b.set(nb.subarray(0,nl),16);
  let o=KOPF;
  for(let i=1;i<neu.length;i++){dv.setInt16(o,neu[i][0]-neu[i-1][0],true);dv.setInt16(o+2,neu[i][1]-neu[i-1][1],true);o+=4}
  for(const z of hw){dv.setUint16(o,z.idx,true);b[o+2]=z.art;b[o+3]=z.nr;dv.setInt16(o+4,z.w,true);o+=6}
  dv.setUint32(o,crc32(b.subarray(0,o)),true);
  return {bytes:b,punkte:neu.length,hinweise:hw.length,laenge:s[s.length-1],geschaetzt,toleranz:tol};
}

function crc32(d){let c=~0;for(const x of d){c^=x;for(let k=0;k<8;k++)c=(c>>>1)^(0xEDB88320&-(c&1))}return ~c>>>0}

/* ---------- Bluetooth ---------- */
const DIENST='5c3a0001-9d5e-4b8a-a1f0-7e2c6b1d0f00';
const STEUER='5c3a0002-9d5e-4b8a-a1f0-7e2c6b1d0f00';
const DATEN='5c3a0003-9d5e-4b8a-a1f0-7e2c6b1d0f00';
const STATUS='5c3a0004-9d5e-4b8a-a1f0-7e2c6b1d0f00';
const FEHLER=['','zu kurz','falsche Kennung','Prüfsumme falsch','zu groß','Inhalt falsch','Lücke in den Daten','Speichern fehlgeschlagen'];

/** Status lesen (16 Byte, protokoll.md) */
function statusLesen(dv){return {version:dv.getUint8(0),akku:dv.getUint8(1),fix:!!dv.getUint8(2),anzeige:dv.getUint8(3),
  route:dv.getUint32(4,true),fortschritt:dv.getUint32(8,true),mtu:dv.getUint16(12,true)}}

/** bytes an das Gerät senden; melde({text, anteil}) */
async function senden(bytes,melde=()=>{}){
  if(!navigator.bluetooth)throw new Error('Dieser Browser kann kein Web Bluetooth (Chrome oder Edge nehmen).');
  melde({text:'Gerät wählen …',anteil:0});
  const geraet=await navigator.bluetooth.requestDevice({filters:[{services:[DIENST]}]});
  const gatt=await geraet.gatt.connect();
  try{
    const d=await gatt.getPrimaryService(DIENST);
    const steuer=await d.getCharacteristic(STEUER),daten=await d.getCharacteristic(DATEN),status=await d.getCharacteristic(STATUS);
    const st=statusLesen(await status.readValue());
    const block=Math.max(16,Math.min(240,(st.mtu||23)-3-4));
    // Antworten des Geräts: 0x81 OK [u32 empfangen], 0x82 Fehler [Code]
    let warte=null;
    const antwort=()=>new Promise((ok,nein)=>{warte={ok,nein};setTimeout(()=>nein(new Error('Das Gerät antwortet nicht.')),5000)});
    steuer.addEventListener('characteristicvaluechanged',e=>{
      const v=e.target.value,w=warte;warte=null;if(!w)return;
      if(v.getUint8(0)===0x81)w.ok(v.byteLength>=5?v.getUint32(1,true):0);
      else w.nein(new Error('Gerät meldet: '+(FEHLER[v.getUint8(1)]||'Fehler '+v.getUint8(1))));
    });
    await steuer.startNotifications();
    const kopf=new DataView(new ArrayBuffer(9));kopf.setUint8(0,0x01);kopf.setUint32(1,bytes.length,true);
    kopf.setUint32(5,new DataView(bytes.buffer,bytes.byteOffset+bytes.length-4).getUint32(0,true),true);
    let a=antwort();await steuer.writeValueWithResponse(kopf.buffer);await a;
    // Daten in Blöcken [u32 Versatz][Bytes]; jeden 16. Block (Bit 31 im Versatz) bestätigen lassen
    for(let o=0,k=0;o<bytes.length;o+=block,k++){
      const t=bytes.subarray(o,o+block),pkt=new Uint8Array(4+t.length),quittung=k%16===15||o+block>=bytes.length;
      new DataView(pkt.buffer).setUint32(0,o+(quittung?0x80000000:0),true);pkt.set(t,4);
      if(quittung){
        a=antwort();await daten.writeValueWithoutResponse(pkt);const n=await a;
        if(n!==Math.min(bytes.length,o+block))throw new Error('Übertragung durcheinander.');
      }else await daten.writeValueWithoutResponse(pkt);
      melde({text:'Senden …',anteil:Math.min(1,(o+block)/bytes.length)});
    }
    a=antwort();await steuer.writeValueWithResponse(new Uint8Array([0x02]));await a;
    melde({text:'Fertig – die Route ist auf dem Gerät.',anteil:1});
  }finally{gatt.disconnect()}
}

const api={bauen,senden,crc32,hinweiseSchaetzen,hinweiseAusKurzform,laengen,statusLesen,ART,DIENST,STEUER,DATEN,STATUS};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.Pfeilnavi=api;
})(this);
