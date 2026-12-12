// Pfeilnavi – Gehäuse zum Drucken (OpenSCAD). Zwei Hälften, verschraubt mit 4 × M2 von unten in
// Gewindeeinsätze im Oberteil, Dichtung in der Nut, Fenster aus 1,5-mm-Acryl.
// Einzelteile exportieren:  openscad -D 'teil="unterteil"' -o unterteil.stl gehaeuse.scad
// Teile: "oberteil", "unterteil", "dichtung" (TPU), "tasterkappe" (TPU), "stopfen" (TPU), "alle" (Ansicht)
//
// Maße der Bauteile sind Richtwerte – vor dem Druck nachmessen und unten anpassen!
// Oberteil und Unterteil: PETG oder ASA (UV-fest), 0,2 mm, 4 Wände; TPU-Teile mit 95A.

teil = "alle";
$fn = 48;

/* ---------- Bauteile (nachmessen) ---------- */
display_platine = [36, 31, 1.6];   // Adafruit 3502 Platine (rund: GC9A01-Modul ~ 39 × 39)
display_aktiv   = [24.5, 21];      // sichtbare Fläche des Sharp 1,3"
display_dicke   = 2.2;             // Glas + Rahmen über der Platine
gps             = [15.5, 15.5, 5.5]; // HGLRC M100 mini
xiao            = [21, 17.8, 1.2]; // XIAO ESP32-C3 Platine
akku            = [50, 34, 5.5];   // LiPo 1000 mAh (Typ 503450)

/* ---------- Gehäuse ---------- */
innen    = [56, 38];   // Innenmaß x/y
wand     = 2.2;
boden    = 2.0;
decke    = 1.6;        // Oberteil über den Bauteilen
h_unter  = 14;         // Innenhöhe Unterteil (Akku, XIAO, Kabel)
h_ober   = 7;          // Innenhöhe Oberteil (Display, GPS)
r_ecke   = 5;
scheibe  = [32, 28, 1.5];  // Acryl-Fenster, liegt außen in einer Tasche
disp_x   = -9;         // Mitte Display (x), GPS rechts daneben
gps_x    = 18.5;
insert_d = 3.2;        // Bohrung für M2-Gewindeeinsatz (Herstellerangabe prüfen)
insert_t = 4.2;
schraube = 2.3;        // Durchgang M2
kopf     = 4.2;        // Senkung für den Schraubenkopf
nut_b    = 1.4;        // Dichtungsnut
nut_t    = 1.0;
lenker   = 31.8;       // Lenkerdurchmesser für den Gummiband-Halter

aussen = [innen[0] + 2 * wand, innen[1] + 2 * wand];
bosse = [for (sx = [-1, 1], sy = [-1, 1]) [sx * (innen[0] / 2 - 2.4), sy * (innen[1] / 2 - 2.4)]];

module rund(g, h, r = r_ecke) {  // abgerundeter Quader, Mitte x/y
  linear_extrude(h) offset(r) square([g[0] - 2 * r, g[1] - 2 * r], center = true);
}

/* ---------- Oberteil: Fenster, Display- und GPS-Fach, Bosse mit Einsätzen ---------- */
module oberteil() {
  difference() {
    union() {
      difference() {
        rund(aussen, h_ober + decke);
        translate([0, 0, -0.01]) rund(innen, h_ober, r_ecke - wand);
      }
      for (b = bosse) translate([b[0], b[1], 0]) cylinder(d = 5.6, h = h_ober);
      // Rippen, die die Display-Platine von innen gegen das Fenster halten (Platine liegt dazwischen)
      for (sy = [-1, 1]) translate([disp_x - display_platine[0] / 2, sy * (display_platine[1] / 2 + 0.3) - (sy > 0 ? 0 : 1.2), h_ober - display_dicke - display_platine[2] - 1.5])
        cube([display_platine[0], 1.2, display_dicke + display_platine[2] + 1.5]);
    }
    // Fenster: Durchbruch für die sichtbare Fläche, außen Tasche für die Scheibe
    translate([disp_x, 0, h_ober - 1]) linear_extrude(decke + 2) offset(1) square([display_aktiv[0], display_aktiv[1]], center = true);
    translate([disp_x, 0, h_ober + decke - scheibe[2]]) linear_extrude(scheibe[2] + 1) offset(1) square([scheibe[0] - 2, scheibe[1] - 2], center = true);
    // Aussparung für Glas und Rahmen des Displays unter der Decke
    translate([disp_x, 0, h_ober - display_dicke]) linear_extrude(display_dicke + 0.01) square([display_aktiv[0] + 4, display_aktiv[1] + 6], center = true);
    // GPS: Antenne nach oben, Decke darüber dünner (nur 1 mm Kunststoff)
    translate([gps_x, 0, h_ober - 0.01]) linear_extrude(decke - 1) square([gps[0], gps[1]], center = true);
    // Gewindeeinsätze
    for (b = bosse) translate([b[0], b[1], -0.01]) cylinder(d = insert_d, h = insert_t);
    // Dichtungsnut unten im Rand
    translate([0, 0, -0.01]) difference() {
      rund([innen[0] + wand + nut_b, innen[1] + wand + nut_b], nut_t, r_ecke - wand / 2 + nut_b / 2);
      translate([0, 0, -1]) rund([innen[0] + wand - nut_b, innen[1] + wand - nut_b], nut_t + 2, r_ecke - wand / 2 - nut_b / 2);
    }
  }
}

/* ---------- Unterteil: Akku, XIAO, USB-C, Taster, Schalter, Halter ---------- */
xiao_z = boden + akku[2] + 1.5;      // XIAO liegt auf Schienen über dem Akku
usb    = [10, 4.8];                   // Öffnung für USB-C (mit TPU-Stopfen)
usb_z  = xiao_z + xiao[2] + 1.6;

module unterteil() {
  difference() {
    union() {
      difference() {
        rund(aussen, boden + h_unter);
        translate([0, 0, boden]) rund(innen, h_unter + 1, r_ecke - wand);
      }
      for (b = bosse) translate([b[0], b[1], 0]) cylinder(d = 5.6, h = boden + h_unter);
      // Schienen für den XIAO an der rechten Stirnseite (USB-C nach außen)
      for (sy = [-1, 1]) translate([innen[0] / 2 - xiao[0] - 1, sy * (xiao[1] / 2 + 0.2) - (sy > 0 ? 0 : 1.5), boden])
        difference() {
          cube([xiao[0] + 1, 1.5, xiao_z - boden + xiao[2] + 1.2]);
          translate([-0.1, sy > 0 ? -0.6 : 1.5 - 0.9, xiao_z - boden]) cube([xiao[0] + 2, 1.5, xiao[2] + 0.2]);
        }
      halter();
    }
    // Schrauben von unten, Köpfe versenkt
    for (b = bosse) translate([b[0], b[1], -1]) {
      cylinder(d = schraube, h = boden + h_unter + 2);
      cylinder(d = kopf, h = 1 + 2.2);
    }
    // USB-C rechts
    translate([innen[0] / 2 - 1, -usb[0] / 2, usb_z - usb[1] / 2]) cube([wand + 2, usb[0], usb[1]]);
    // Taster links (Kurzhubtaster 6 × 6, TPU-Kappe von außen)
    translate([-innen[0] / 2 - wand - 1, 0, boden + h_unter - 6]) rotate([0, 90, 0]) cylinder(d = 8, h = wand + 2);
    // Schiebeschalter (SS12D00) unten, Hebel nach außen
    translate([-innen[0] / 2 + 8, -innen[1] / 2 + 6, -1]) cube([7, 3.2, boden + 2]);
    // Gummiband-Schlitze im Halter
    for (sx = [-1, 1]) translate([sx * 14 - 2.5, -aussen[1] / 2 - 1, -lenker / 2 - 4]) cube([5, aussen[1] + 2, lenker / 2 + 3.5]);
  }
}

// Sattel für den Lenker mit zwei Schlitzen für O-Ringe / Gummibänder / Kabelbinder.
// Wer lieber eine Garmin-Halterung nimmt: Halter weglassen (halter_an = false) und eine
// Quarter-Turn-Platte unten aufkleben oder als STL vereinigen (siehe README).
halter_an = true;
module halter() {
  if (halter_an) difference() {
    translate([-20, -aussen[1] / 2 + 3, -6]) cube([40, aussen[1] - 6, 6.01]);
    translate([-25, 0, -lenker / 2 - 2.5]) rotate([0, 90, 0]) cylinder(d = lenker, h = 50, $fn = 96);
  }
}

/* ---------- TPU-Teile ---------- */
module dichtung() {  // flach gedruckt, 1,6 mm hoch: wird in die Nut gedrückt
  difference() {
    rund([innen[0] + wand + nut_b - 0.2, innen[1] + wand + nut_b - 0.2], 1.6, r_ecke - wand / 2 + nut_b / 2);
    translate([0, 0, -1]) rund([innen[0] + wand - nut_b + 0.2, innen[1] + wand - nut_b + 0.2], 4, r_ecke - wand / 2 - nut_b / 2);
  }
}
module tasterkappe() {  // steckt von außen im Loch, innen drückt ein Stößel auf den Taster
  cylinder(d = 11, h = 0.8);
  cylinder(d = 7.9, h = 0.8 + wand - 0.3);
  translate([0, 0, 0.8]) cylinder(d = 3, h = wand + 1.5);
  translate([0, 0, 0.8 + wand - 0.3]) cylinder(d1 = 8.6, d2 = 7.2, h = 0.8);  // Rastwulst
}
module stopfen() {
  translate([-6, -3.4, 0]) cube([12, 6.8, 0.8]);
  translate([-usb[0] / 2 + 0.15, -usb[1] / 2 + 0.15, 0]) cube([usb[0] - 0.3, usb[1] - 0.3, wand + 1.5]);
  translate([-6, 3.4, 0]) cube([12, 6, 0.6]);  // Lasche, bleibt am Gehäuse (ankleben)
}

/* ---------- Ausgabe ---------- */
if (teil == "oberteil") rotate([180, 0, 0]) oberteil();
else if (teil == "unterteil") unterteil();
else if (teil == "dichtung") dichtung();
else if (teil == "tasterkappe") tasterkappe();
else if (teil == "stopfen") stopfen();
else {
  color("SeaGreen") unterteil();
  color("Gainsboro", 0.85) translate([0, 0, boden + h_unter + 12]) oberteil();
  color("LightSkyBlue", 0.5) translate([disp_x, 0, boden + h_unter + 12 + h_ober + decke - scheibe[2]]) linear_extrude(scheibe[2]) square([scheibe[0] - 2.4, scheibe[1] - 2.4], center = true);
  translate([0, 0, boden + h_unter + 6]) color("Black") dichtung();
}
