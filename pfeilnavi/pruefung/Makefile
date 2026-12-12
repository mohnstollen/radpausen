# Navigationskern und Routenformat auf dem Rechner prüfen: make -C pfeilnavi/pruefung
SRC=../firmware/src
AUS=build
pruefen: $(AUS)/navi_test
	node bauen.js $(AUS)
	$(AUS)/navi_test $(AUS)
$(AUS)/navi_test: navi_test.cpp $(SRC)/navi.cpp $(SRC)/navi.h $(SRC)/ubx.cpp $(SRC)/ubx.h
	mkdir -p $(AUS)
	g++ -std=c++17 -O1 -g -Wall -Wextra -fsanitize=address,undefined -I$(SRC) navi_test.cpp $(SRC)/navi.cpp $(SRC)/ubx.cpp -o $@
.PHONY: pruefen

# Alle Anzeigen als Bild (ohne Gerät): build/vorschau.png
GFX=../firmware/.pio/libdeps/sharp/Adafruit GFX Library
# (Sharp 168×144 → vorschau.png, CYD 320×240 gelb auf schwarz → vorschau-cyd.png)
vorschau: $(AUS)/vorschau $(AUS)/vorschau-cyd
	rm -rf $(AUS)/bilder $(AUS)/bilder-cyd && mkdir -p $(AUS)/bilder $(AUS)/bilder-cyd
	$(AUS)/vorschau $(AUS)/bilder
	$(AUS)/vorschau-cyd $(AUS)/bilder-cyd
	python3 vorschau/vorschau.py $(AUS)/bilder $(AUS)/vorschau.png
	FARBE=1 python3 vorschau/vorschau.py $(AUS)/bilder-cyd $(AUS)/vorschau-cyd.png
VORSCHAU_QUELLEN=vorschau/vorschau.cpp $(SRC)/anzeige.cpp "$(GFX)/Adafruit_GFX.cpp"
VORSCHAU_FLAGS=-std=c++17 -O1 -DARDUINO=100 -DANZEIGE_VORSCHAU -Ivorschau -I"$(GFX)" -I$(SRC)
$(AUS)/vorschau $(AUS)/vorschau-cyd: vorschau/vorschau.cpp $(SRC)/anzeige.cpp $(SRC)/anzeige.h
	@test -d "$(GFX)" || (echo "Erst einmal in pfeilnavi/firmware „pio run“ ausführen (holt Adafruit GFX)"; exit 1)
	mkdir -p $(AUS)
	g++ $(VORSCHAU_FLAGS) $(VORSCHAU_QUELLEN) -o $(AUS)/vorschau
	g++ $(VORSCHAU_FLAGS) -DVORSCHAU_B=320 -DVORSCHAU_H=240 $(VORSCHAU_QUELLEN) -o $(AUS)/vorschau-cyd
.PHONY: vorschau
