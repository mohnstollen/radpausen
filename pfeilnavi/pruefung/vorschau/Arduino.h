// Pfeilnavi – Ersatz für Arduino.h, nur um anzeige.cpp mit Adafruit_GFX auf dem Rechner zu zeichnen
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <algorithm>
using std::max;
using std::min;
#define PROGMEM
typedef bool boolean;
typedef uint8_t byte;
class __FlashStringHelper;
#define F(s) (reinterpret_cast<const __FlashStringHelper*>(s))
uint32_t millis();
inline float radians(float g) { return g * 0.017453292f; }
class String {
  const char* s_;
 public:
  String(const char* s = "") : s_(s) {}
  const char* c_str() const { return s_; }
  unsigned length() const { return strlen(s_); }
};
#include "Print.h"
