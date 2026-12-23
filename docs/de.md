# Volkszähler

[Volkszähler](https://volkszaehler.org/) ist das freie Smart-Meter-Projekt, das
in Deutschland weit verbreitet ist: [vzlogger](https://github.com/volkszaehler/vzlogger)
liest die Zähler aus (ein optischer Lesekopf an einem SML-Zähler, S0-Impulse,
ein Gaszähler, Temperatursensoren …), und die Middleware speichert die Werte in
einer Datenbank. Diese Integration liest die JSON-API der Middleware und holt
jeden Kanal in Gladys: ein Gerät pro Kanal, mit seinem aktuellen Wert
(Leistung, Durchfluss, Temperatur …) und, bei Strom-, Wärme-, Gas- und
Wasserzählern, dem Zählerstand. Die Stromzählerstände kann der Energie-Tab von
Gladys nutzen. Eine Szene kann reagieren, wenn ein Kanal nicht mehr
aktualisiert wird, den Verbrauch eines Tages oder Monats lesen und Werte aus
Gladys zu Volkszähler hinzufügen; ein Dashboard-Widget zeigt die Zähler auf
einen Blick.

Getestet mit dem offiziellen Docker-Image volkszaehler/volkszaehler (mit
MariaDB), mit Kanälen jeder Art, die über seine API angelegt und mit Werten
gefüllt wurden. Ohne die Hardware entwickelt: Rückmeldungen sind in
[den Issues](https://github.com/guim31/gladys-volkszaehler/issues) willkommen.

## Was du brauchst

- Gladys Assistant 5.2.0 oder neuer.
- Eine Volkszähler-Middleware, die vom Gladys-Rechner aus erreichbar ist: ein
  Raspberry Pi mit dem Volkszähler-Image, eine klassische Installation oder das
  Docker-Image.
- Die Kanäle der Middleware **öffentlich**, oder ihre UUIDs (keine Anmeldung: Die
  Middleware hat keine Authentifizierung).

Die Integration liest nur, außer du nutzt die Szenenaktion „Einen Wert zu
Volkszähler hinzufügen“: Dann fügt sie nur dem angegebenen Kanal Werte hinzu.

## Erste Schritte

### 1. Adresse und Kanäle finden

Öffne das Volkszähler-Frontend im Browser und notiere die Adresse:
`http://192.168.1.20` bei einem Raspberry Pi, `http://192.168.1.20:8080` beim
Docker-Image. Du kannst die Adresse des Frontends oder der Middleware
(`…/middleware.php`) einfügen: Die Integration findet die Middleware. Die UUID
eines Kanals steht in seinen Details (Schaltfläche „i“ in der Kanalliste des
Frontends).

### 2. Die Integration konfigurieren

Öffne in Gladys die Konfigurationsseite der Integration:

- **Volkszähler-Adresse**: die oben notierte Adresse.
- **Zu verfolgende Kanäle**: UUIDs von Kanälen oder Gruppen, durch Kommas
  getrennt. Eine Gruppe bringt alle ihre Kanäle mit, auch private. Leer: alle
  öffentlichen Kanäle.
- **Erzeugungskanäle**: UUIDs der Kanäle, die eine Erzeugung messen
  (Solaranlage, Einspeiseregister 2.8.0 eines Smart Meters). Gladys zählt sie
  als Erzeugung, nicht als Verbrauch.
- **Aktualisierungsintervall**: von 10 Sekunden bis 5 Minuten, standardmäßig
  30 Sekunden. Jede Aktualisierung ist eine einzige Anfrage für alle Kanäle.
- **Kanal gestoppt nach**: Ein Kanal ohne neuen Wert seit dieser Dauer gilt als
  gestoppt (standardmäßig 15 Minuten, „Nie“ schaltet die Prüfung ab).
- **Sprache der Namen und Meldungen**: Sprache der Funktionsnamen, der
  Szenenvariablen und der Fehler.

Klicke dann auf **Verbindung testen**: Die Integration liest die Middleware und
nennt die Zahl der Kanäle, der Zählerstände, der gestoppten Kanäle und der
nicht gefundenen UUIDs.

### 3. Die Geräte hinzufügen

Öffne den Tab **Entdecken** der Integration: Es gibt ein Gerät pro Kanal, nach
seinem Titel benannt. Füge die gewünschten hinzu. Bekommt ein Kanal später
einen Initialverbrauch, erscheint das Gerät als geändert: Klicke auf
**Aktualisieren**, um seinen Zählerstand hinzuzufügen. Ein umbenannter Kanal
behält in Gladys seinen ersten Namen.

## Die Geräte

Jeder Kanal hat eine Funktion **aktueller Wert**, je nach Kanaltyp:

| Volkszähler-Kanaltyp                             | In Gladys                               |
| ------------------------------------------------ | --------------------------------------- |
| El. Energie (S0-Impulse, Leistungswerte), Zähler | Leistung in W (mit Vorzeichen)          |
| Spannung, Strom                                  | Spannung, Strom                         |
| Gas (Impulse, Sensor, Zähler)                    | Gasdurchfluss in m³/h                   |
| Wasser (Impulse, Zähler), Durchfluss             | Wasserdurchfluss in m³/h                |
| Wärme (Impulse, Sensor, Zähler)                  | Wärmeleistung in W                      |
| Temperatur, Luftfeuchtigkeit, Luftdruck          | Temperatur, Luftfeuchtigkeit, Luftdruck |
| Windgeschwindigkeit, Beleuchtungsstärke, CO2     | Geschwindigkeit, Licht, CO2             |
| Füllstand                                        | Volumen in Litern                       |
| Sensor, Zähler (Einheit nach Wahl)               | Nach seiner Einheit, sonst generisch    |
| Frequenz, Betriebsstunden, andere Einheiten      | Generischer Sensor, Einheit im Namen    |

Die Strom-, Wärme-, Gas- und Wasserkanäle bekommen außerdem einen
**Zählerstand**:

- bei einem Zähler, der sein Register speichert (ein SML-Zähler, den vzlogger
  ausliest, Typ „electric meter“, „gas meter“ …), der letzte Stand selbst, bei
  jeder Aktualisierung;
- bei einem Impuls- oder Leistungskanal nur, wenn der Kanal einen
  **Initialverbrauch** hat (in den Kanaleigenschaften einstellen, 0 wenn
  unbekannt): der Initialverbrauch plus alles, was seit dem ersten Wert gezählt
  wurde, alle 5 Minuten, wie die Spalte „Gesamt“ des Frontends. Wie im
  Frontend nach Tagen gruppiert, fehlt der erste Tag des Kanals: ein fester
  Versatz, ohne Einfluss auf den von Gladys berechneten Verbrauch.

Ein Stromzählerstand ist ein Energie-Index in kWh, den der Energie-Tab von
Gladys in Verbrauch und Kosten umrechnet; steht der Kanal unter
**Erzeugungskanäle**, zählt er als Erzeugung. Gas- und Wasserzählerstände sind
in m³, Wärme in kWh (außerhalb des Energie-Tabs, der sie wie Strom berechnen
würde).

Ein Impulszähler schreibt nichts, solange nichts fließt: Seine Leistung sinkt
mit der Zeit ohne Impuls (höchstens ein Impuls über die Zeit seit dem letzten),
wie der Zähler es anzeigen würde, und er gilt nie als gestoppt. Der letzte Wert
eines anderen **gestoppten** Kanals wird nicht erneut als frisch gesendet. Das
Abzeichen des Geräts zeigt „lokal“, und „nicht erreichbar“, solange die
Middleware nicht antwortet.

## Dashboard

Das Widget **Volkszähler** hat zwei Einstellungen:

- **Gerät (leer: Übersicht)**: leer zeigt es die Zahl der aktuellen und
  gestoppten Kanäle, dann eine Zeile pro Kanal mit seinem Wert, die gestoppten
  zuerst; mit einem Gerät seinen aktuellen Wert und Zählerstand als Live-Kacheln,
  den Tagesverbrauch und die Zeit der letzten Aktualisierung;
- **Blöcke eines Geräts**: den Tagesverbrauch oder die letzte Aktualisierung
  ausblenden.

## Szenen

### Auslöser

**Volkszähler-Kanal gestoppt oder zurück**: Ein Kanal hat in der unter **Kanal
gestoppt nach** eingestellten Zeit keinen neuen Wert erhalten (vzlogger
gestoppt, Lesekopf vom Zähler gefallen), oder wird wieder aktualisiert. Filter:
das Gerät und die Änderung (Gestoppt, Wieder aktuell). Variablen: der Kanal,
seine UUID, der Zustand, die Minuten seit dem letzten Wert und der letzte Wert.
Beim Start der Integration wird nichts ausgelöst, nur bei einer Änderung
während des Betriebs.

### Aktionen

**Einen Volkszähler-Verbrauch lesen**: der Verbrauch eines Zählers in einem
Zeitraum (heute, gestern, dieser Monat, letzter Monat, dieses Jahr), in kWh für
Strom und Wärme, m³ für Gas, Litern für Wasser, wie von der Middleware
berechnet. Ausgaben: **Verbrauch** und **Einheit**, für die nächsten Aktionen
der Szene.

**Einen Wert zu Volkszähler hinzufügen**: fügt jetzt eine Zahl zu einem Kanal
hinzu. Felder: **Kanal-UUID** und **Wert** (eine Szenenvariable, zum Beispiel
ein Wert, den „Gerätewert abrufen“ kurz vorher gelesen hat). Ausgabe:
**Hinzugefügt**. Lege den Kanal vorher in Volkszähler an (zum Beispiel einen
„Sensor“ mit deiner Einheit).

### Ideen für Szenen

- **Tagesbericht**: jeden Morgen „Einen Volkszähler-Verbrauch lesen“ (gestern)
  für den Zähler, dann eine Nachricht „Gestern: {{consumption}} {{unit}}“.
- **Lesekopf abgefallen**: Auslöser „Volkszähler-Kanal gestoppt oder zurück“,
  Änderung „Gestoppt“ → Nachricht „{{channel_name}} seit {{minutes}} min
  gestoppt“.
- **Ein Zigbee-Sensor in Volkszähler**: Auslöser auf die Temperatur eines
  Gladys-Sensors, „Gerätewert abrufen“, dann „Einen Wert zu Volkszähler
  hinzufügen“ auf einem Sensorkanal.

## Fehlerbehebung

- **„Volkszähler antwortet nicht“**: Prüfe die Adresse im Browser von einem
  Rechner im selben Netzwerk wie Gladys. Der Container der Integration löst
  keine `.local`-Namen auf: Nimm lieber die IP-Adresse.
- **„Keine Volkszähler-Middleware unter dieser Adresse“**: Die Adresse öffnet
  eine andere Webseite. Probiere `http://adresse/middleware.php/channel.json`
  im Browser: Die Antwort muss eine JSON-Liste sein.
- **Kein Kanal gefunden**: Mache die Kanäle im Frontend öffentlich, oder gib
  ihre UUIDs (oder die einer Gruppe) unter **Zu verfolgende Kanäle** ein.
- **Kein Zählerstand bei einem Impulskanal**: Stelle seinen Initialverbrauch
  ein, dann **Aktualisiere** das Gerät im Tab „Entdecken“.
- **Ein Kanal erscheint gestoppt, obwohl er aktualisiert wird**: Die Uhren von
  Gladys und vom Volkszähler-Server weichen ab, oder der Kanal wird seltener
  geschrieben als die eingestellte Dauer. Erhöhe **Kanal gestoppt nach**.

## Grenzen

- Eine Middleware pro Installation der Integration.
- Die Historie, die schon in Volkszähler liegt, wird nicht in Gladys
  importiert.
- Virtuelle Kanäle und Kanäle mit frei gewählter Einheit werden ein
  generischer Sensor, wenn Gladys ihre Einheit nicht kennt, ohne Zählerstand.
- Die Middleware hat keine Authentifizierung: Jeder im Netzwerk kann sie lesen
  und Werte hinzufügen. Lass sie in deinem lokalen Netzwerk.
- Der Zählerstand eines Impulskanals wird über die ganze Historie berechnet,
  nach Tagen gruppiert: Bei einer großen Datenbank ist das die schwerste
  Anfrage, deshalb nur alle 5 Minuten und nur für die hinzugefügten Geräte.
