# Prüfprotokoll

| Prüfung | Beobachtung |
| --- | --- |
| Paarvergleich und Berechnung | Automatisierte Tests für vollständige Paarbildung, Fortsetzung, halbe Punkte, Eisenhower ausschließlich bei Punktgleichstand, gleiche Ränge und Erweiterung mit gespeicherten Entscheidungen. |
| Aufgaben-Finder | Automatisierter Test für Zeitgrenze, Zuständigkeit, Wartestatus, Abhängigkeiten und unveränderte Ausgangsdaten. |
| Chromium | Ansichten bei 390, 820 und 1440 Pixeln ohne horizontalen Überlauf. Aufgabe anlegen und bearbeiten, Paar beantworten, Entscheidung rückgängig machen, fortsetzen, Dark Mode, JSON-Export und -Import sowie CSV erfolgreich geprüft. |
| PWA | Manifest ohne Fehler, Service Worker aktiv. Offline-Neuladen, Offline-Erfassung und Fortsetzen eines Vergleichs erfolgreich im lokalen Beispiel geprüft. |
| Supabase | Migration auf dem Zielprojekt angewendet. Einladungen mit falschem Empfänger, Wiederverwendung des Codes und Mitgliedschaftsspoofing wurden abgewiesen. SQL-Prüfung mit drei Benutzerrollen in zwei Familien erfolgreich. Geprüft wurden öffentliche, private und gemeinsame Sichtbarkeit, anonymer Zugriff, Änderungsverlauf, Versionskonflikt und RLS für private Anhänge. Testtransaktion zurückgerollt. |
| Auth | Echte Registrierung und Login zweier bestätigter Benutzer sowie E-Mail-Zustellung sind offen. Die Auth-API lehnte die reservierte Testadresse bei der Registrierung ab. |
| Geräteübergreifende Synchronisierung | Versionsschutz in Supabase erfolgreich geprüft. Ende-zu-Ende-Synchronisierung angemeldeter Sitzungen, Realtime-Zustellung, Wiederverbindung nach Offline-Änderungen und Binär-Uploads sind offen. |
| iOS | Installation auf einem physischen iPhone, Teilen-Menü, Spracheingabe, Systemmeldungen und PDF-Druck sind offen. |
| GitHub Pages | HTTP 200 für die bisherige Repository-Seite. Git-Push und Schreib-API antworteten 403. Die App wurde lokal ausgeliefert. |

Der Chromium-Test verwendet ein frisches Browserprofil und löscht die Beispiel- und Sitzungsdaten am jeweiligen Test-Origin. Starte zuerst den Entwicklungsserver und Chromium mit einem separaten Profil und Remote-Debugging auf Port 9333. Führe dann `node tests/browser-smoke.mjs http://127.0.0.1:3000/` aus.

Die automatisierten Logiktests laufen mit `node --test tests/*.test.mjs`.
