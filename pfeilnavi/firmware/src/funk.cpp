// Pfeilnavi – Bluetooth LE (siehe funk.h, Ablauf in protokoll.md). NimBLE-Arduino 2.x.
#include "funk.h"

#include <Arduino.h>
#include <NimBLEDevice.h>

#include "navi.h"

namespace funk {

#define DIENST "5c3a0001-9d5e-4b8a-a1f0-7e2c6b1d0f00"
#define STEUER "5c3a0002-9d5e-4b8a-a1f0-7e2c6b1d0f00"
#define DATEN "5c3a0003-9d5e-4b8a-a1f0-7e2c6b1d0f00"
#define STATUS "5c3a0004-9d5e-4b8a-a1f0-7e2c6b1d0f00"

enum : uint8_t { BEGINN = 0x01, ENDE = 0x02, OK = 0x81, FEHLER = 0x82 };
enum : uint8_t { F_ZU_KURZ = 1, F_KENNUNG, F_PRUEFSUMME, F_ZU_GROSS, F_INHALT, F_LUECKE, F_SPEICHERN };

static uint8_t* buf = nullptr;  // pn::max_bytes(), auf dem Heap (siehe navi.h)
static volatile size_t laenge = 0, empfangen = 0;
static volatile uint32_t crcSoll = 0;
static volatile bool aktiv = false, bereit = false;
static volatile uint16_t mtu = 23;
static NimBLECharacteristic *steuer, *status_;
static Status st;

static void antwort(uint8_t art, uint32_t wert) {
  uint8_t b[5] = {art};
  if (art == OK) {
    memcpy(b + 1, &wert, 4);
    steuer->setValue(b, 5);
  } else {
    b[1] = (uint8_t)wert;
    steuer->setValue(b, 2);
  }
  steuer->notify();
}
static void abbrechen(uint8_t code) {
  aktiv = false;
  antwort(FEHLER, code);
}

class SteuerRuf : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo&) override {
    NimBLEAttValue v = c->getValue();
    if (v.size() < 1) return;
    if (v[0] == BEGINN && v.size() >= 9) {
      uint32_t n, crc;
      memcpy(&n, v.data() + 1, 4);
      memcpy(&crc, v.data() + 5, 4);
      if (!buf || n > pn::max_bytes()) return abbrechen(F_ZU_GROSS);
      if (n < pn::KOPF + 4) return abbrechen(F_ZU_KURZ);
      laenge = n;
      crcSoll = crc;
      empfangen = 0;
      bereit = false;
      aktiv = true;
      antwort(OK, 0);
    } else if (v[0] == ENDE) {
      if (!aktiv || empfangen != laenge) return abbrechen(F_LUECKE);
      aktiv = false;
      pn::Fehler e = pn::routeLesen(buf, laenge, nullptr);
      if (e != pn::Fehler::OK) return abbrechen((uint8_t)e);
      uint32_t crc;
      memcpy(&crc, buf + laenge - 4, 4);
      if (crc != crcSoll) return abbrechen(F_PRUEFSUMME);
      bereit = true;  // Hauptschleife speichert und antwortet (gespeichert())
    }
  }
};

class DatenRuf : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo&) override {
    if (!aktiv) return;
    NimBLEAttValue v = c->getValue();
    if (v.size() < 5) return;
    uint32_t o;
    memcpy(&o, v.data(), 4);
    bool quittung = o & 0x80000000u;
    o &= 0x7FFFFFFFu;
    size_t n = v.size() - 4;
    if (o != empfangen || o + n > laenge) return abbrechen(F_LUECKE);
    memcpy(buf + o, v.data() + 4, n);
    empfangen = o + n;
    if (quittung) antwort(OK, empfangen);
  }
};

class ServerRuf : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer*, NimBLEConnInfo& i) override { mtu = i.getMTU(); }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo&, int) override {
    aktiv = false;
    mtu = 23;
    NimBLEDevice::startAdvertising();
  }
  void onMTUChange(uint16_t m, NimBLEConnInfo&) override { mtu = m; }
};

static void statusSetzen() {
  uint8_t b[16] = {1, st.akku, st.fix, st.anzeige};
  memcpy(b + 4, &st.route, 4);
  memcpy(b + 8, &st.fortschritt, 4);
  uint16_t m = mtu;
  memcpy(b + 12, &m, 2);
  status_->setValue(b, sizeof b);
}

class StatusRuf : public NimBLECharacteristicCallbacks {
  void onRead(NimBLECharacteristic*, NimBLEConnInfo&) override { statusSetzen(); }  // aktuelle MTU
};

void beginnen(const char* name) {
  puffer();
  NimBLEDevice::init(name);
  NimBLEDevice::setMTU(247);
  NimBLEDevice::setPower(3);  // dBm – reicht für das Handy daneben
  NimBLEServer* s = NimBLEDevice::createServer();
  s->setCallbacks(new ServerRuf());
  NimBLEService* d = s->createService(DIENST);
  steuer = d->createCharacteristic(STEUER, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::NOTIFY);
  steuer->setCallbacks(new SteuerRuf());
  d->createCharacteristic(DATEN, NIMBLE_PROPERTY::WRITE_NR)->setCallbacks(new DatenRuf());
  status_ = d->createCharacteristic(STATUS, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  status_->setCallbacks(new StatusRuf());
  statusSetzen();
  NimBLEAdvertising* a = NimBLEDevice::getAdvertising();
  a->addServiceUUID(DIENST);
  a->setName(name);
  a->enableScanResponse(true);
  a->start();
}

uint8_t* puffer() {
  if (!buf) buf = (uint8_t*)malloc(pn::max_bytes());
  return buf;
}
float empfang() { return aktiv && laenge ? (float)empfangen / laenge : -1; }
bool verbunden() { return NimBLEDevice::getServer()->getConnectedCount() > 0; }

bool fertig(size_t& n) {
  if (!bereit) return false;
  bereit = false;
  n = laenge;
  return true;
}

void gespeichert(bool ok) {
  if (ok) antwort(OK, (uint32_t)laenge);
  else antwort(FEHLER, F_SPEICHERN);
}

void status(const Status& s) {
  st = s;
  statusSetzen();
  if (verbunden()) status_->notify();
}

}  // namespace funk
