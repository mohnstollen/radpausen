// Testrouten für navi_test bauen: GPX → .bin (mit sender.js), dazu eine Hin-und-zurück-Strecke.
// Aufruf: node bauen.js <ausgabeordner>
'use strict';
const fs=require('fs'),path=require('path');
const P=require('../sender.js');
const aus=process.argv[2]||'.';
const gpx=fs.readFileSync(path.join(__dirname,'../../tests/fixtures/haken.gpx'),'utf8');
const punkte=[...gpx.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"/g)].map(m=>[+m[1],+m[2]]);
const schreib=(name,r)=>{fs.writeFileSync(path.join(aus,name),r.bytes);
  console.log(`${name}: ${r.punkte} Punkte, ${r.hinweise} Hinweise, ${Math.round(r.laenge)} m, ${r.bytes.length} Byte`)};
schreib('haken.bin',P.bauen({name:'Hakenrunde',punkte}));
// 1 km nach Osten und auf derselben Straße zurück
const hz=[];for(let i=0;i<=100;i++)hz.push([49.5,10.9+i*0.000138]);for(let i=99;i>=0;i--)hz.push([49.5,10.9+i*0.000138]);
schreib('hinzurueck.bin',P.bauen({name:'Hin und zurück',punkte:hz}));
// Kurvige Acht (kreuzt sich in der Mitte), zweimal herum: ~18 km, Start = Mitte der zweiten Runde
const acht=[];
for(let i=0;i<=2400;i++){const a=i/1200*2*Math.PI,x=1500*Math.sin(a),y=700*Math.sin(2*a)+40*Math.sin(a*17);
  acht.push([49.5+y/111195,10.9+x/(111195*Math.cos(49.5*Math.PI/180))])}
schreib('acht.bin',P.bauen({name:'Acht',punkte:acht}));
// Stadt: Blöcke von 150 m, viele Ecken, kreuzt und befährt Straßen mehrfach (auch in Gegenrichtung)
const stadt=[[0,0]],SCHRITT={O:[1,0],W:[-1,0],N:[0,1],S:[0,-1]};
for(const c of 'OONNWNOOSSOOONNNWWWWSSSOONONOSSSSWWWNNNOOO'){const [x,y]=stadt[stadt.length-1],[dx,dy]=SCHRITT[c];
  for(let k=1;k<=6;k++)stadt.push([x+dx*k/6,y+dy*k/6])}
schreib('stadt.bin',P.bauen({name:'Stadt',punkte:stadt.map(([x,y])=>[49.5+y*150/111195,10.9+x*150/(111195*Math.cos(49.5*Math.PI/180))])}));
// Mit Hinweisen in Kurzform (wie von BRouter): Kreisverkehr, 2. Ausfahrt, an der ersten Ecke
schreib('kurzform.bin',P.bauen({name:'Kurzform',punkte,hinweise:[[Math.round(49.5*1e5),Math.round(10.913832*1e5),'K',-90,2]]}));
