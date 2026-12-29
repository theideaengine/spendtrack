# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · Deutsch · [Français](README.fr.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

Diese Übersetzung wurde mit KI erstellt; wenn etwas abweicht, gilt die englische README.

Behalte im Blick, was du ausgibst. Die App läuft auf deinem eigenen Computer, und deine Daten bleiben dort.

![Die Übersicht mit Beispieldaten: Ausgaben nach Kategorie, Sparziele und anstehende Rechnungen rund um das Bild eines kleinen Zimmers](screenshot.webp)

Gebaut von The Idea Engine. Technik: Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts und ein kleiner Python-Dienst, der Kontoauszüge liest.

## Was die App kann

- Buchungen, Kategorien, Monatsbudgets, wiederkehrende Rechnungen und Regeln, die Einkäufe in Kategorien einordnen
- Import von Konto- und Kartenauszügen (CSV oder PDF). Auszüge von Revolut, Wise, American Express und Trading 212 werden anhand des Namens erkannt und gelesen. Jede andere CSV wird über die Zuordnung der Spalten gelesen
- Mehrere Währungen, mit Wechselkursen der Europäischen Zentralbank, Kontostände je Konto, Vermögen
- Eine Hauptwährung deiner Wahl (beim ersten Start oder in den Einstellungen): Summen, Diagramme und Berichte werden darin angezeigt
- Zehn Sprachen: English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. Die App startet in der Sprache deines Browsers; du kannst sie beim ersten Start oder in den Einstellungen ändern
- Eine Übersicht mit privater und geschäftlicher Ansicht, Verläufe, Sparziele und eine Prüfung auf ungewöhnliche Ausgaben
- Zusätzliche Seiten, die du in den Einstellungen einschaltest: Geschäftliches, fehlende Belege, Dienstreisen, Urlaube, Auto, Rente, Umzug, Immobilienverkauf
- Lesen eines Belegfotos mit einem Bildmodell auf deinem eigenen Computer (Ollama)

Alles im Code, in den Tests und in den Beispieldaten ist erfunden.

## Prüfungen beim Import

Ein Kontoauszug, der Summen oder einen laufenden Kontostand abdruckt, muss auf den Cent genau dazu passen, sonst wird er nicht importiert. Die App zeigt, was im Auszug steht, was sie gelesen hat und wie groß die Differenz ist. Ein „trotzdem importieren“ gibt es nicht. Eine Datei, die nichts zum Abgleichen abdruckt, etwa eine einfache CSV, kann importiert werden, und die App sagt dann, dass es keine Summen zum Abgleichen gibt.

## Was deinen Computer verlässt

Standardmäßig nur eines: Die App lädt die Euro-Wechselkurse von der Europäischen Zentralbank herunter.

Belegfotos werden von einem Modell in Ollama auf deinem eigenen Computer gelesen. Eine freiwillige Einstellung ändert das. Mit `RECEIPT_ENGINE=openrouter` und deinem eigenen `OPENROUTER_API_KEY` in `.env` wird jedes Belegbild an openrouter.ai, einen Dienst eines Drittanbieters, geschickt und dort gelesen. Das ist ausgeschaltet, solange du es nicht einstellst. Kontoauszüge werden nirgendwohin geschickt.

Der Kontoauszugleser läuft in einem Container, der Dienste auf deinem Computer erreichen kann (für Ollama). Er hat keinen veröffentlichten Port. Er liest Dateien, die andere erstellt haben, deshalb ist das einzige Geheimnis, das er lesen kann, sein eigenes Zugriffstoken, nicht die Datenbankpasswörter oder der Anmeldeschlüssel. Auch die App selbst kann das Passwort des Datenbankadministrators nicht lesen.

## Voraussetzungen

- [Docker](https://docs.docker.com/get-docker/) mit Compose v2
- Etwa 2,5 GB freier Arbeitsspeicher für die drei Container (Datenbank 0,5 GB, App 1 GB, Parser 1 GB)
- Nur für Belegfotos: Ollama mit einem Bildmodell, zum Beispiel `qwen2.5vl:7b`. Unter Linux muss Ollama auf der Adresse der Docker-Brücke lauschen (zum Beispiel `OLLAMA_HOST=172.17.0.1`), denn die Voreinstellung 127.0.0.1 ist aus einem Container nicht erreichbar

## Starten

Docker muss laufen. Öffne ein Terminal und führe aus (ohne Git: auf der GitHub-Seite **Code**, dann **Download ZIP**, entpacken und in diesem Ordner nur die letzte Zeile ausführen):

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

Öffne <http://localhost:3170>. Beim ersten Start wird die App gebaut, das dauert ein paar Minuten; spätere Starts dauern Sekunden.
Du musst nichts ausfüllen: Passwörter und Schlüssel werden für dich erzeugt und bleiben auf deinem Computer.

Die erste Seite bietet zwei Wege:

- **Mit Beispieldaten umsehen**: ein Jahr erfundene Ausgaben, mit Inhalt auf jeder Seite.
- **Mit meinen eigenen Zahlen starten**: Lege eine Anmeldung an und beginne mit leeren Büchern. Die Beispieldaten werden dabei gelöscht.

Solange es noch keine Anmeldung gibt, kann jeder, der die Seite auf diesem Computer öffnet, sie einrichten. Danach leitet dich die Einrichtungsseite zur Anmeldung weiter.

| | |
|---|---|
| Stoppen | `docker compose down` (deine Daten bleiben) |
| Aktualisieren | `git pull`, dann `docker compose up -d --build` |
| Sichern | siehe unten |
| Anderer Port | schreibe `PORT=8080` in eine Datei namens `.env` neben `docker-compose.yml`, dann `docker compose up -d`. In Git Bash, macOS und Linux geht auch `PORT=8080 docker compose up -d` |
| Alles löschen | `docker compose down -v` |

### Sichern und wiederherstellen

Diese Befehle funktionieren in PowerShell, der Eingabeaufforderung, Git Bash, macOS und Linux gleich. Die Datei wird im Datenbank-Container geschrieben und dann herauskopiert, sodass keine Shell ihre Zeichenkodierung ändern kann, und die Datenbankbefehle laufen über `sh -c`, damit Git Bash unter Windows den Pfad `/tmp` nicht umschreiben kann.

In `backup.sql` in diesem Ordner sichern (kopiere die Datei danach an einen sicheren Ort):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

`backup.sql` wiederherstellen (das ersetzt, was die App jetzt enthält):

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

Die App ist nur von deinem eigenen Computer aus erreichbar.

## Gut zu wissen

- Jede Buchung behält ihre eigene Währung. In Summen wird sie in die Hauptwährung umgerechnet; eine Währung ohne Kurs wird beim Import abgelehnt und nie 1:1 gezählt. Die Kurse sind gegen den Euro angegeben, daher wird jedes andere Währungspaar über ihn umgerechnet. Ist für einen Tag kein Kurs der Europäischen Zentralbank gespeichert, wird eine feste Tabelle in `src/lib/currency.ts` verwendet.
- Budgets, Sparziele, Urlaubsbudgets und die Monatswerte des Vermögens merken sich die Währung, in der sie eingegeben oder gespeichert wurden. Ein Wechsel der Hauptwährung rechnet nur um, was du siehst, und ändert nichts Gespeichertes.
- Die Übersetzungen wurden mit KI erstellt und von keinem Muttersprachler geprüft. Daten und Zahlen richten sich nach der Sprache; Summen in Rupien werden in Lakh und Crore gruppiert. Namen, die du eingegeben hast, und Namen in den Dateien deiner Bank werden nie übersetzt. Die Standardkategorien werden in der Sprache gespeichert, die du beim ersten Start hattest.
- Die Anmeldung ist auf 5 Versuche pro Minute je E-Mail-Adresse und 10 pro Minute insgesamt begrenzt. Fünf falsche Passwörter sperren das Konto für 15 Minuten. Alle Aufrufer auf diesem Computer teilen sich die Grenze von 10.
- Abmelden beendet nur die Sitzung dieses Browsers. Eine Seite zum Ändern des Passworts gibt es noch nicht. Ein vergessenes Passwort lässt sich nicht zurücksetzen, also schreib es auf.
- Seiten zusätzlicher Module bleiben über ihre Adresse erreichbar, wenn das Modul ausgeschaltet ist. Das Ausschalten blendet es im Menü aus und löscht nichts.
- Budgets werden je Kategorie auf der Seite Budgets festgelegt.
- Die Wechselkurse werden im Hintergrund aktualisiert. Sie kommen von der Europäischen Zentralbank und reichen bis zu deiner ältesten Buchung zurück, sodass jede zum Kurs ihres eigenen Tages umgerechnet wird. `npm run fx:update` macht dasselbe von Hand (`-- --full` für alle vergangenen Tage). Die zusätzlichen Seiten für Reisen, Auto, Umzug und Immobilie rechnen stattdessen zu einem aktuellen Kurs um.
- Außerdem in der App: an eine Buchung angehängte Dateien, das Aufteilen einer Buchung auf Kategorien, Rückgängigmachen eines Regeldurchlaufs, ein CSV-Export des Vermögens und Vorschläge für wiederkehrende Rechnungen.
- Eine Seite, die nicht geladen werden kann, zeigt eine Fehlerkarte innerhalb des Menüs. Die Einzelheiten stehen in `docker compose logs app`.

## Für Entwickler

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # trage dort die zwei Werte und ein eigenes JWT_SECRET ein
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, braucht scripts/parser-requirements.txt
```

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/app` | Seiten und API-Routen |
| `src/lib` | Fachlogik (wo möglich rein, mit Unit-Tests) |
| `src/lib/messages` | eine Datei je Sprache, mit dem englischen Text als Schlüssel. `node scripts/i18n-keys.mjs de` listet auf, was fehlt |
| `scripts/` | Parser für Kontoauszüge (Python), Aktualisierung der Wechselkurse |
| `prisma/` | Schema, Migrationen, Seed |
| `docker/` | Startskripte der Container |
| `tests/` | Vitest-Suiten, Pytest-Tests der Parser mit künstlichen Testdaten |

## Datenhygiene

Kontoauszüge, Exporte, Sicherungen und Dumps gehören nie in dieses Repository (siehe `.gitignore`).
Bewahre sie außerhalb des Arbeitsverzeichnisses auf.
