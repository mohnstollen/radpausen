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
vorschau: $(AUS)/vorschau
	rm -rf $(AUS)/bilder && mkdir -p $(AUS)/bilder
	$(AUS)/vorschau $(AUS)/bilder
	python3 vorschau/vorschau.py $(AUS)/bilder $(AUS)/vorschau.png
$(AUS)/vorschau: vorschau/vorschau.cpp $(SRC)/anzeige.cpp $(SRC)/anzeige.h
	@test -d "$(GFX)" || (echo "Erst einmal in pfeilnavi/firmware „pio run“ ausführen (holt Adafruit GFX)"; exit 1)
	mkdir -p $(AUS)
	g++ -std=c++17 -O1 -DARDUINO=100 -DANZEIGE_VORSCHAU -Ivorschau -I"$(GFX)" -I$(SRC) vorschau/vorschau.cpp $(SRC)/anzeige.cpp "$(GFX)/Adafruit_GFX.cpp" -o $@
.PHONY: vorschau
