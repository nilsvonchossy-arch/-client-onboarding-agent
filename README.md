# Onboard · Client Onboarding Agent

Ein eigenständig betreibbarer Onboarding-Arbeitsbereich mit deutscher Oberfläche: Kunden aufnehmen, Unterlagen einsammeln, Nachrichten vorbereiten und den Kickoff organisieren.

[![Application checks](https://github.com/nilsvonchossy-arch/-client-onboarding-agent/actions/workflows/ci.yml/badge.svg?branch=codex%2Fonboarding-mvp)](https://github.com/nilsvonchossy-arch/-client-onboarding-agent/actions)

## Funktionen

- **Kundenübersicht:** Suche, Statusfilter, Fristen, Fortschritt und Aktivitäten.
- **Onboarding-Pläne:** Vorlagen für Bau/Handwerk und Agenturen/Beratung. Mit einem OpenAI-Schlüssel werden individuelle Pläne erstellt; der verwendete Modus ist sichtbar.
- **Kundenportal:** Persönlicher, widerrufbarer Link ohne Team-Passwort. Kunden sehen ausschließlich ihre eigenen Anforderungen und Dateien.
- **Dokumente:** Echte Uploads für PDF, PNG und JPEG, maximal 5 MiB pro Datei und 50 Dateien pro Kunde. Einreichung und Freigabe sind getrennte Schritte.
- **Agent:** Willkommensentwurf beim Anlegen eines Kunden; Erinnerungsentwürfe für fällige, fehlende Anforderungen. Prüfung manuell oder alle 15 Minuten bei laufendem Server.
- **Nachrichten:** Entwürfe bearbeiten und kopieren. Optionaler Resend-Versand nach ausdrücklicher Freigabe in der Oberfläche. Kein automatischer Versand.
- **Kickoff:** Kunden fragen einen Wunschtermin an; das Team bestätigt nach Prüfung aller Anforderungen. Export als ICS-Kalenderdatei.
- **Persistenz:** SQLite für Datensätze und Sessions, geschütztes Dateiverzeichnis für Uploads.
- **Responsive Oberfläche:** Teamansicht und Kundenportal für Desktop, Tablet und Smartphone.

## Schnell starten

Voraussetzung: **Node.js 24 oder neuer**. Die Anwendung hat keine externen Laufzeit-Abhängigkeiten und benötigt keinen Build-Schritt.

~~~bash
git clone --branch codex/onboarding-mvp https://github.com/nilsvonchossy-arch/-client-onboarding-agent.git client-onboarding-agent
cd client-onboarding-agent
cp .env.example .env
~~~

In `.env` ein eigenes `ADMIN_PASSWORD` mit mindestens 12 Zeichen eintragen. Anschließend:

~~~bash
npm start
~~~

Öffne **http://localhost:3000** und melde dich mit diesem Passwort an.

Der Arbeitsbereich startet leer. Über **Mit Beispieldaten erkunden** können drei klar gekennzeichnete Beispielkunden angelegt werden. E-Mail-Versand an Beispielkunden ist gesperrt.

### Entwicklung auf dem iPad

Ein Devcontainer ist enthalten. Öffne den Branch in **GitHub Codespaces** im Browser und führe dieselben Startschritte im Terminal aus. Anschließend Port 3000 in der Codespaces-Portübersicht öffnen.

Bei einer weitergeleiteten Adresse muss `PUBLIC_URL` auf diese HTTPS-Adresse zeigen; danach den Server neu starten. Eine private Codespaces-Vorschau dient der Entwicklung. Sie ist kein dauerhaftes Hosting und kein extern zugängliches Kundenportal.

## Ein vollständiger Durchlauf

1. **Neuer Kunde:** Unternehmen, Kontaktperson, Projekt und Frist eingeben.
2. Plan und Anforderungen prüfen; bei Bedarf zusätzliche Anforderungen ergänzen.
3. **Portal-Link** öffnen oder direkt mit dem Kunden teilen.
4. Kunde lädt Dateien hoch, bestätigt Angaben und nennt einen Wunschtermin.
5. Eingereichte Anforderungen im Team-Arbeitsbereich **freigeben** oder **erneut anfordern**.
6. Willkommens- und Erinnerungsentwürfe unter **Agent & Entwürfe** prüfen.
7. Nach vollständiger Freigabe den **Kickoff bestätigen**, Kalenderdatei herunterladen und das Onboarding abschließen.

Der Portal-Link gewährt Zugriff auf diesen Kundenbereich. Über **Link erneuern** wird ein alter Link sofort ungültig.

## Konfiguration

Werte ausschließlich auf dem Server in `.env` bzw. im Secret-Store des Hosters setzen. Nach Änderungen den Server neu starten.

| Variable | Zweck |
| --- | --- |
| `ADMIN_PASSWORD` | Erforderliches Team-Passwort, mindestens 12 Zeichen |
| `PORT` | Server-Port, Standard `3000` |
| `HOST` | Bind-Adresse, lokal `127.0.0.1` |
| `PUBLIC_URL` | Erreichbare Basisadresse für Portal-Links und Herkunftsprüfung |
| `DATA_DIR` | Persistentes Datenverzeichnis, Standard `./data` |
| `AGENCY_NAME` | Teamname in Oberfläche und Vorlagen |
| `OPENAI_API_KEY` | Optional: echte KI-Planung aktivieren |
| `OPENAI_MODEL` | Modell mit strukturierten Ausgaben, Standard `gpt-4.1-mini` |
| `RESEND_API_KEY` | Optional: Versand über Resend |
| `MAIL_FROM` | Verifizierte Absenderadresse im E-Mail-Dienst |
| `COOKIE_SECURE` | `true` bei HTTPS; HTTPS in `PUBLIC_URL` aktiviert dies automatisch |

Ohne KI-Schlüssel entsteht ein **Vorlagenplan**. Mit Schlüssel werden die eingegebenen Kundendaten inklusive Projektkontext zur Planung an OpenAI übertragen. Ein fehlgeschlagener KI-Aufruf zeigt einen Fehler und hinterlässt keinen halbfertigen Kunden.

Ohne E-Mail-Konfiguration bleiben Nachrichten **Entwürfe**. Beim Versand wird der aktuelle Portal-Link angehängt. „Bestätigt“ bedeutet, dass Resend den Versand angenommen hat, nicht dass die E-Mail zugestellt oder gelesen wurde.

Unklare Versandversuche werden nicht automatisch wiederholt. Den Status in diesem Fall beim Anbieter prüfen. Bestätigte Sendungen werden bei wiederholten Anfragen nicht erneut ausgelöst. Veraltete Erinnerungen werden vor dem Versand blockiert; ein neuer Agentenlauf aktualisiert offene Entwürfe.

## Docker und Hosting

~~~bash
docker compose up --build -d
~~~

Compose setzt eine ausgefüllte `.env` voraus und bindet den Host-Port nur an `127.0.0.1:3000`. Für Zugriff aus dem Internet einen HTTPS-Reverse-Proxy davor betreiben und `PUBLIC_URL` entsprechend setzen.

SQLite und Uploads liegen im persistenten Volume `onboarding-data`. Für eine einfache konsistente Sicherung die Anwendung stoppen und das gesamte Datenverzeichnis bzw. Volume sichern. Das Volume beim Aktualisieren beibehalten.

Healthcheck: `GET /api/health`. Das Anlegen des Repositories startet kein Hosting.

## Tests

Fach-, API- und Integrationstests benötigen keine externen Dienste:

~~~bash
npm run check
npm test
~~~

Geprüft werden Zugangsschutz, Isolation der Kundenportale, Uploads, vollständiges Onboarding, Persistenz über Neustarts, Kalenderexport, idempotente Erinnerungen und erfolgreiche/unklare Versandantworten. Externe Dienste werden simuliert; es entstehen keine echten Sendungen oder kostenpflichtigen Modellaufrufe.

Optionale Browserprüfung:

~~~bash
npm install --no-save --package-lock=false @playwright/test@1.56.1
npx playwright install chromium
npx playwright test
~~~

Browsertests verwenden Testdaten unter `data/browser-tests`. Vor wiederholten lokalen Läufen dieses Testverzeichnis bei gestopptem Testserver entfernen.

GitHub Actions führt Syntaxprüfung, API-Tests, Server-Startprüfung, Chromium-Browsertests in Desktop- und iPad-Abmessungen sowie einen Docker-Build aus. Screenshots und Fehler-Traces liegen im privaten Workflow-Artefakt `browser-checks`. Der iPad-Test prüft die Bildschirmgröße in Chromium; er ist kein Test auf einem echten iPad oder in Safari.

## Aufbau

~~~text
server.mjs                  HTTP-Server, Sessions, API und Agentenlauf
lib/domain.mjs              Validierung, Vorlagen und Kalenderexport
lib/database.mjs            SQLite-Schema und versionierte Migrationen
lib/providers.mjs           OpenAI- und Resend-Anbindung
public/                     Teamoberfläche und Kundenportal
tests/                      Fach-, API- und Browserprüfungen
Dockerfile / compose.yaml   Betrieb mit persistentem Datenspeicher
~~~

## Grenzen dieser Version

Die Anwendung ist für **ein Team mit einem gemeinsamen Admin-Zugang** ausgelegt. Individuelle Rollen, SSO und mehrere getrennte Organisationen sind noch nicht implementiert.

Kalender werden nicht auf freie Zeiten geprüft oder direkt synchronisiert. CRM-Synchronisation, E-Mail-Eingang, Zustell-Webhooks und automatisches Auslesen der Dokumenteninhalte sind noch nicht angebunden.

Für einen dauerhaft erreichbaren Link wird ein Server mit Node.js 24 oder Docker benötigt.
