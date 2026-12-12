const {test,expect}=require('@playwright/test');
const path=require('path');

// Pfeilnavi (pfeilnavi/): Strecke aufbereiten und per Web Bluetooth senden. Das Gerät ist hier
// nachgebildet und verhält sich wie funk.cpp (Ablauf in pfeilnavi/protokoll.md). Den Navigationskern
// prüft pfeilnavi/pruefung (make), dort mit denselben Bytes aus sender.js.
const HAKEN=path.join(__dirname,'fixtures','haken.gpx');

// Nachgebildetes Pfeilnavi: nimmt BEGINN/Daten/ENDE an wie die Firmware, Fehler auf Wunsch
function geraet(opt){
  window.__pn={empfangen:null,schreiben:[],opt};
  const U='-9d5e-4b8a-a1f0-7e2c6b1d0f00';
  let laenge=0,buf=null,n=0,aktiv=false;
  const ch=(uuid,props)=>{
    const c=new EventTarget();
    c.uuid=uuid;
    c.melden=bytes=>{const v=new DataView(Uint8Array.from(bytes).buffer);Object.defineProperty(c,'value',{value:v,configurable:true});
      setTimeout(()=>c.dispatchEvent(new Event('characteristicvaluechanged')),1)};
    c.startNotifications=async()=>c;
    Object.assign(c,props);
    return c;
  };
  const ok=w=>[0x81,w&255,w>>8&255,w>>16&255,w>>>24];
  const steuer=ch('5c3a0002'+U,{async writeValueWithResponse(b){
    const d=new DataView(b instanceof ArrayBuffer?b:b.buffer);window.__pn.schreiben.push('steuer:'+d.getUint8(0));
    if(d.getUint8(0)===1){laenge=d.getUint32(1,true);buf=new Uint8Array(laenge);n=0;aktiv=true;steuer.melden(ok(0))}
    else if(d.getUint8(0)===2){
      if(n!==laenge)return steuer.melden([0x82,6]);
      if(window.__pn.opt.fehler)return steuer.melden([0x82,window.__pn.opt.fehler]);
      window.__pn.empfangen=Array.from(buf);steuer.melden(ok(laenge));
    }
  }});
  const daten=ch('5c3a0003'+U,{async writeValueWithoutResponse(b){
    const d=new DataView(b.buffer,b.byteOffset,b.byteLength);let o=d.getUint32(0,true);const q=o>=0x80000000;o&=0x7fffffff;
    if(!aktiv||o!==n)return steuer.melden([0x82,6]);
    buf.set(new Uint8Array(b.buffer,b.byteOffset+4,b.byteLength-4),o);n=o+b.byteLength-4;
    window.__pn.schreiben.push('daten:'+(b.byteLength-4)+(q?'!':''));
    if(q)steuer.melden(ok(n));
  }});
  const status=ch('5c3a0004'+U,{async readValue(){const v=new DataView(new ArrayBuffer(16));v.setUint8(0,1);v.setUint16(12,window.__pn.opt.mtu,true);return v}});
  const dienst={getCharacteristic:async u=>({[steuer.uuid]:steuer,[daten.uuid]:daten,[status.uuid]:status})[u]};
  const gatt={connected:false,connect:async()=>{gatt.connected=true;return gatt},disconnect(){gatt.connected=false},getPrimaryService:async()=>dienst};
  Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{requestDevice:async f=>{
    window.__pn.filter=f;return {name:'Pfeilnavi',gatt}}}});
}

test('Pfeilnavi: GPX aufbereiten und in Blöcken senden',async({page})=>{
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.addInitScript(geraet,{mtu:100});
  await page.goto('/pfeilnavi/senden.html');
  await page.setInputFiles('#datei',HAKEN);
  await expect(page.locator('#name')).toHaveValue('Hakenrunde');
  await expect(page.locator('#i-km')).toHaveText('3,5 km');
  await expect(page.locator('#i-abz')).toContainText('2 ');  // links, rechts
  await page.click('#senden');
  await expect(page.locator('#stand')).toHaveText('Fertig – die Route ist auf dem Pfeilnavi.');
  const pn=await page.evaluate(()=>window.__pn);
  expect(pn.filter).toEqual({filters:[{services:['5c3a0001-9d5e-4b8a-a1f0-7e2c6b1d0f00']}]});
  const b=pn.empfangen;
  expect(String.fromCharCode(...b.slice(0,4))).toBe('PNV1');
  // Kopf: 3 Hinweise (links, rechts, Ziel), Name
  const dv=new DataView(Uint8Array.from(b).buffer);
  expect(dv.getUint16(6,true)).toBe(3);
  expect(String.fromCharCode(...b.slice(16,26))).toBe('Hakenrunde');
  expect(b.length).toBe(32+4*(dv.getUint16(4,true)-1)+6*3+4);
  // Prüfsumme stimmt
  expect(await page.evaluate(b=>Pfeilnavi.crc32(Uint8Array.from(b.slice(0,-4))),b)).toBe(dv.getUint32(b.length-4,true));
  // Blöcke passen in die MTU (100 − 3 − 4 Byte Versatz), der letzte wird quittiert
  expect(pn.schreiben[0]).toBe('steuer:1');
  expect(pn.schreiben.at(-1)).toBe('steuer:2');
  expect(pn.schreiben.filter(s=>s.startsWith('daten:')).every(s=>parseInt(s.slice(6))<=93)).toBe(true);
  expect(pn.schreiben.at(-2)).toMatch(/!$/);
  expect(errs).toEqual([]);
});

test('Pfeilnavi: lange Strecke wird vereinfacht und quittiert alle 16 Blöcke',async({page})=>{
  await page.addInitScript(geraet,{mtu:247});
  await page.goto('/pfeilnavi/senden.html');
  const r=await page.evaluate(()=>{
    // 60 km Zickzack mit Punkten alle 5 m: muss unter 8000 Punkte kommen
    const p=[];for(let i=0;i<12000;i++){const k=i*5;p.push([50+Math.floor(k/1000)%2*0.0003+Math.sin(k/700)*0.01,10+k/72000])}
    const b=Pfeilnavi.bauen({name:'Lang',punkte:p});
    return {punkte:b.punkte,laenge:b.laenge,groesse:b.bytes.length};
  });
  expect(r.punkte).toBeLessThanOrEqual(8000);
  expect(r.laenge).toBeGreaterThan(59000);
  const f=require('fs'),os=require('os'),gpx=path.join(os.tmpdir(),`pn-${process.pid}-lang.gpx`);
  let s='<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>';
  for(let i=0;i<3000;i++)s+=`<trkpt lat="${(50+Math.sin(i/40)*0.01+i%2*0.0001).toFixed(6)}" lon="${(10+i*0.0002).toFixed(6)}"/>`;  // Zacken: bleiben
  f.writeFileSync(gpx,s+'</trkseg></trk></gpx>');
  await page.setInputFiles('#datei',gpx);
  await page.click('#senden');
  await expect(page.locator('#stand')).toHaveText('Fertig – die Route ist auf dem Pfeilnavi.');
  const pn=await page.evaluate(()=>window.__pn);
  const d=pn.schreiben.filter(s=>s.startsWith('daten:'));
  expect(d.length).toBeGreaterThan(16);
  d.forEach((s,i)=>expect(s.endsWith('!')).toBe(i%16===15||i===d.length-1));
});

test('Pfeilnavi: Fehler des Geräts wird angezeigt',async({page})=>{
  await page.addInitScript(geraet,{mtu:247,fehler:3});
  await page.goto('/pfeilnavi/senden.html');
  await page.setInputFiles('#datei',HAKEN);
  await page.click('#senden');
  await expect(page.locator('#stand')).toHaveText('Gerät meldet: Prüfsumme falsch');
  await expect(page.locator('#stand')).toHaveClass('err');
});
