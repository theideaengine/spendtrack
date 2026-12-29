# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · Italiano · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

Questa traduzione è stata fatta con l'IA; se qualcosa differisce, vale il README inglese.

Tieni traccia di quanto spendi. L'app gira sul tuo computer e i tuoi dati restano lì.

![La pagina Panoramica con i dati di esempio: spese per categoria, obiettivi e bollette in arrivo intorno all'immagine di una piccola stanza](screenshot.webp)

Realizzato da The Idea Engine. Tecnologie: Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts e un piccolo servizio Python che legge gli estratti conto.

## Cosa fa

- Movimenti, categorie, budget mensili, bollette ricorrenti e regole che ordinano gli acquisti in categorie
- Importazione di estratti conto bancari e delle carte (CSV o PDF). Gli estratti conto di Revolut, Wise, American Express e Trading 212 sono riconosciuti e letti in base al nome. Ogni altro CSV è letto abbinando le colonne
- Più valute, con i tassi di cambio della Banca centrale europea, saldi per conto, patrimonio netto
- Una valuta principale a tua scelta (al primo avvio o nelle Impostazioni): totali, grafici e report sono mostrati in questa valuta
- Dieci lingue: English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. L'app si avvia nella lingua del tuo browser; puoi cambiarla al primo avvio o nelle Impostazioni
- Una panoramica con vista privata e vista lavoro, andamenti, obiettivi e un controllo delle spese insolite
- Pagine facoltative da attivare nelle Impostazioni: attività, ricevute mancanti, trasferte, vacanze, auto, pensione, trasloco, vendita immobile
- Lettura della foto di una ricevuta con un modello di visione sul tuo computer (Ollama)

Tutto ciò che è nel codice, nei test e nella demo è inventato.

## Controlli all'importazione

Un estratto conto che stampa totali o un saldo progressivo deve corrispondere al centesimo, altrimenti non viene importato. L'app mostra cosa stampa l'estratto conto, cosa ha letto e la differenza. Non esiste un «importa lo stesso». Un file che non stampa niente con cui confrontare, come un semplice CSV, può essere importato, e l'app dice che non ha totali con cui confrontare.

## Cosa esce dal tuo computer

Per impostazione predefinita una sola cosa: l'app scarica i tassi di cambio dell'euro dalla Banca centrale europea.

Le foto delle ricevute sono lette da un modello in Ollama sul tuo computer. Un'impostazione facoltativa cambia questo. Con `RECEIPT_ENGINE=openrouter` e la tua `OPENROUTER_API_KEY` in `.env`, ogni immagine di ricevuta viene inviata a openrouter.ai, un servizio di terzi, e letta lì. È disattivata finché non la imposti tu. Gli estratti conto non vengono mai inviati da nessuna parte.

Il lettore di estratti conto gira in un container che può raggiungere i servizi sul tuo computer (per Ollama). Non ha porte pubblicate. Legge file creati da altri, quindi l'unico segreto che può leggere è il proprio token di accesso, non le password del database né la chiave di accesso degli utenti. Nemmeno l'app può leggere la password di amministratore del database.

## Requisiti

- [Docker](https://docs.docker.com/get-docker/) con Compose v2
- Circa 2,5 GB di memoria libera per i tre container (database 0,5 GB, app 1 GB, parser 1 GB)
- Solo per le foto delle ricevute: Ollama con un modello di visione, per esempio `qwen2.5vl:7b`. Su Linux Ollama deve ascoltare sull'indirizzo del bridge di Docker (per esempio `OLLAMA_HOST=172.17.0.1`), perché un container non può raggiungere il valore predefinito, 127.0.0.1

## Avvio

Docker deve essere in esecuzione. Apri un terminale ed esegui (senza Git: nella pagina GitHub scegli **Code**, poi **Download ZIP**, estrai ed esegui solo l'ultima riga in quella cartella):

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

Apri <http://localhost:3170>. Il primo avvio compila l'app e richiede qualche minuto; quelli successivi richiedono pochi secondi.
Non c'è niente da compilare: password e chiavi vengono create per te e restano sul tuo computer.

La prima pagina offre due strade:

- **Dai un'occhiata con dati di esempio**: un anno di spese inventate, con qualcosa in ogni pagina.
- **Inizia con i miei numeri**: crea un accesso e parti da zero. La demo viene eliminata quando lo fai.

Finché non esiste il primo accesso, chiunque apra la pagina su questo computer può configurarla. Dopo, la pagina di configurazione ti manda ad accedere.

| | |
|---|---|
| Fermare | `docker compose down` (i tuoi dati restano) |
| Aggiornare | `git pull`, poi `docker compose up -d --build` |
| Fare un backup | vedi sotto |
| Un'altra porta | scrivi `PORT=8080` in un file chiamato `.env` accanto a `docker-compose.yml`, poi `docker compose up -d`. In Git Bash, macOS e Linux funziona anche `PORT=8080 docker compose up -d` |
| Eliminare tutto | `docker compose down -v` |

### Backup e ripristino

Questi comandi funzionano allo stesso modo in PowerShell, Prompt dei comandi, Git Bash, macOS e Linux. Il file viene scritto dentro il container del database e poi copiato fuori, così nessuna shell può cambiarne la codifica, e i comandi del database passano per `sh -c` così Git Bash su Windows non può riscrivere il percorso `/tmp`.

Fare il backup in `backup.sql` in questa cartella (poi copialo in un posto sicuro):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

Ripristinare `backup.sql` (sostituisce ciò che l'app contiene ora):

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

L'app è raggiungibile solo dal tuo computer.

## Buono a sapersi

- Ogni movimento mantiene la sua valuta. I totali lo convertono nella valuta principale; una valuta senza tasso viene rifiutata all'importazione e non è mai contata 1:1. I tassi sono quotati rispetto all'euro, quindi ogni altra coppia è convertita passando per l'euro. Dove per un giorno non è salvato nessun tasso della Banca centrale europea, si usa una tabella fissa in `src/lib/currency.ts`.
- Budget, obiettivi, budget delle vacanze e mesi del patrimonio netto ricordano la valuta in cui sono stati scritti o salvati. Cambiare la valuta principale converte ciò che vedi e non modifica niente di salvato.
- Le traduzioni sono state fatte con l'IA e nessun madrelingua le ha controllate. Date e numeri seguono la lingua; i totali in rupie sono raggruppati in lakh e crore. I nomi che hai scritto tu e i nomi nei file della tua banca non vengono mai tradotti. Le categorie predefinite sono salvate nella lingua che avevi al primo avvio.
- L'accesso è limitato a 5 tentativi al minuto per lo stesso indirizzo e-mail e a 10 al minuto in tutto. Cinque password sbagliate bloccano l'account per 15 minuti. Tutti i chiamanti su questo computer condividono il limite di 10.
- Uscire chiude solo la sessione di questo browser. Non c'è ancora una pagina per cambiare la password. Una password dimenticata non si può reimpostare: annotala.
- Le pagine dei moduli facoltativi restano raggiungibili dal loro indirizzo quando il modulo è disattivato. Disattivare un modulo lo nasconde dal menu e non cancella niente.
- I budget si impostano per categoria, nella pagina Budget.
- I tassi di cambio si aggiornano in background. Arrivano dalla Banca centrale europea e risalgono fino al tuo movimento più vecchio, così ognuno è convertito al tasso del suo giorno. `npm run fx:update` fa lo stesso a mano (`-- --full` per tutti i giorni passati). Le pagine facoltative di viaggi, auto, trasloco e immobile convertono invece a un tasso attuale.
- Nell'app ci sono anche: file allegati a un movimento, la suddivisione di un movimento tra più categorie, l'annullamento dell'esecuzione di una regola, un'esportazione CSV del patrimonio netto e suggerimenti per le bollette ricorrenti.
- Una pagina che non si carica mostra una scheda di errore dentro il menu. I dettagli sono in `docker compose logs app`.

## Per sviluppatori

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # inserisci i due valori e un tuo JWT_SECRET
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, richiede scripts/parser-requirements.txt
```

## Struttura

| Percorso | Contenuto |
|---|---|
| `src/app` | pagine e route API |
| `src/lib` | logica di dominio (pura dove possibile, con test unitari) |
| `src/lib/messages` | un file per lingua, con il testo inglese come chiave. `node scripts/i18n-keys.mjs de` elenca cosa manca |
| `scripts/` | parser degli estratti conto (Python), aggiornamento dei tassi di cambio |
| `prisma/` | schema, migrazioni, seed |
| `docker/` | script di avvio dei container |
| `tests/` | suite vitest, test pytest dei parser con dati di prova sintetici |

## Igiene dei dati

Estratti conto, esportazioni, backup e dump non fanno mai parte di questo repository (vedi `.gitignore`).
Tienili fuori dall'albero di lavoro.
