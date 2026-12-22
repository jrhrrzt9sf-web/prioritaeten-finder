# Prioritäten-Finder · Familienedition

[App öffnen](https://jrhrrzt9sf-web.github.io/prioritaeten-finder/)

## Einstieg

1. Anmelden oder ein Konto erstellen. Neue Konten benötigen eine bestätigte E-Mail.
2. Unter **Profil** eine Familie anlegen. Über **Mitglied einladen** einen Link für die E-Mail-Adresse der zweiten Person erzeugen. Diese Person meldet sich mit der bestätigten E-Mail an und löst den Link ein.
3. Aufgaben über **Neue Aufgabe** oder die Schnellerfassung anlegen. Der Name genügt. Entferne **Mit Familie teilen**, wenn die Aufgabe privat bleiben soll.
4. Unter **Vergleich** den gewünschten Bereich wählen. Neue und fehlende Paare lassen sich ergänzen. Ein vollständiger Neustart setzt den gewählten Bereich zurück.
5. Über **Heute** fokussieren oder nach Zeit, Energie und Ort filtern. Unter **Kalender** lassen sich Fälligkeiten und geplante Tage einsehen und als ICS exportieren.

Auf dem iPhone die App in Safari öffnen und im Teilen-Menü **Zum Home-Bildschirm** wählen. Die App nach dem Hinzufügen über das neue Symbol starten.

## Betrieb

GitHub Pages veröffentlicht den statischen Inhalt aus `main` und dem Wurzelverzeichnis. Die Anwendung benötigt keinen Build-Schritt. Für lokale Entwicklung genügt `python3 -m http.server 3000`. Die Tests starten mit `node --test tests/*.test.mjs`.

Das Schema liegt in [supabase/migrations](supabase/migrations). Der Client verwendet den öffentlichen Publishable Key, die Auth-Sitzung des Benutzers und die durch RLS abgesicherte Data API. Supabase Auth benötigt die Pages-Adresse als **Site URL** sowie eine passende Redirect-Freigabe für Bestätigungslinks. Die Registrierung hängt von einem erreichbaren E-Mail-Dienst ab. Benachrichtigungen in dieser Version werden bei geöffneter App geprüft. Anhänge benötigen eine Online-Verbindung.

Änderungen werden lokal vorgemerkt und später synchronisiert. Die App prüft die Versionsnummer vor einem Schreibvorgang. Gleichzeitige Änderungen an demselben Eintrag können unter **Profil** geprüft und aufgelöst werden. Benutzerdaten im lokalen Speicher sind an das angemeldete Konto auf diesem Gerät gebunden. Beim Abmelden wird der Kontocache entfernt.

**Listen → Exportieren** bietet Text, CSV und die Druckansicht für PDF sowie Kopieren und Teilen. **Profil → Datensicherung** exportiert JSON und importiert Aufgaben als Kopien. Bestehende Vergleiche bleiben beim Import erhalten.

## Apple Kalender und Erinnerungen

Öffne in der App **Kalender → Apple Kalender abonnieren** und erstelle einen privaten Kalenderlink. Öffne am iPhone **Kalender → Kalender → Kalender hinzufügen → Kalenderabonnement hinzufügen** und setze den Link ein. Apple übernimmt fällige und geplante Aufgaben sowie Erinnerungstermine aus dem Familienbereich und aktualisiert das Abo in eigenen Abständen. Der Link gewährt Lesezugriff auf die enthaltenen Termine. Du kannst ihn in der App widerrufen oder ersetzen.

Für einen Termin mit Alarm öffne die gespeicherte Aufgabe und wähle **In Apple Kalender übernehmen**. Die Kalenderdatei enthält einen Alarm für die eingegebene Uhrzeit. Importiere den Termin in einen Kalender, der Mitteilungen erlaubt. Bei Änderungen am Termin aktualisiere ihn auch im Kalender. App-eigene Erinnerungen erscheinen bei geöffneter App.

Die aktuelle Ansicht einschließlich aktiver Filter wird unter **Listen → Liste drucken** für den Druck und PDF aufbereitet. Die Erklärung der Aufgabenfelder findest du unter **Profil → Hilfe zur App**.

Unter **Heute** lässt sich nach Kategorie, Person und Prioritätenbereich filtern. In der Aufgabenmaske schiebt **Ganz oben anheften** die Aufgabe in der Übersicht vor die Vergleichsränge. Bei mehreren angehefteten Aufgaben steht die zuletzt angeheftete zuerst. Vergleichspunkte werden separat berechnet.

Die installierte App zeigt ihre Versionsnummer unter **Profil**. Bei Änderungen am App-Code oder am Backend wird die Nummer in `version.js` erhöht. GitHub Actions prüft die Erhöhung, und der Service Worker nutzt die Versionsnummer für den Offline-Cache.

Wähle unter **Anmelden → Passwort vergessen** deine Konto-E-Mail-Adresse. Öffne den Link aus der E-Mail und gib das neue Passwort zweimal ein. Für den Rücksetzlink muss die öffentliche App-Adresse in Supabase Auth als Weiterleitungsziel erlaubt sein.
