# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md) · Français · [Italiano](README.it.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

Cette traduction a été faite avec une IA ; en cas de différence, c'est le README anglais qui fait foi.

Suivez ce que vous dépensez. L'application tourne sur votre propre ordinateur et vos données y restent.

![La page Aperçu avec les données de démonstration : dépenses par catégorie, objectifs et factures à venir autour de l'image d'une petite pièce](screenshot.webp)

Créé par The Idea Engine. Technologies : Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts et un petit service Python qui lit les relevés.

## Ce que fait l'application

- Opérations, catégories, budgets mensuels, factures récurrentes et règles qui classent les achats par catégories
- Import de relevés bancaires et de carte (CSV ou PDF). Les relevés Revolut, Wise, American Express et Trading 212 sont reconnus et lus d'après leur nom. Tout autre CSV est lu en associant les colonnes
- Plusieurs devises, avec les taux de change de la Banque centrale européenne, les soldes par compte, le patrimoine net
- Une devise principale de votre choix (au premier démarrage ou dans les Réglages) : les totaux, graphiques et rapports s'affichent dans cette devise
- Dix langues : English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. L'application démarre dans la langue de votre navigateur ; changez-la au premier démarrage ou dans les Réglages
- Un aperçu avec une vue privée et une vue professionnelle, les évolutions, les objectifs et une détection des dépenses inhabituelles
- Des pages facultatives à activer dans les Réglages : activité professionnelle, justificatifs manquants, déplacements professionnels, vacances, voiture, pension, déménagement, vente immobilière
- La lecture d'une photo de justificatif par un modèle de vision sur votre propre ordinateur (Ollama)

Tout ce qui se trouve dans le code, les tests et la démo est inventé.

## Contrôles à l'import

Un relevé qui imprime des totaux ou un solde courant doit concorder au centime près, sinon il n'est pas importé. L'application montre ce que le relevé imprime, ce qu'elle a lu et l'écart. Il n'y a pas d'« importer quand même ». Un fichier qui n'imprime rien à comparer, comme un simple CSV, peut être importé, et l'application indique qu'il n'a aucun total à comparer.

## Ce qui sort de votre ordinateur

Par défaut, une seule chose : l'application télécharge les taux de change de l'euro auprès de la Banque centrale européenne.

Les photos de justificatifs sont lues par un modèle dans Ollama sur votre propre ordinateur. Un réglage facultatif change cela. Avec `RECEIPT_ENGINE=openrouter` et votre propre `OPENROUTER_API_KEY` dans `.env`, chaque image de justificatif est envoyée à openrouter.ai, un service tiers, et lue là-bas. C'est désactivé tant que vous ne le configurez pas. Les relevés ne sont jamais envoyés nulle part.

Le lecteur de relevés tourne dans un conteneur qui peut atteindre des services sur votre ordinateur (pour Ollama). Il n'a aucun port publié. Il lit des fichiers créés par d'autres, c'est pourquoi le seul secret qu'il peut lire est son propre jeton d'accès, pas les mots de passe de la base de données ni la clé de connexion. L'application elle-même ne peut pas non plus lire le mot de passe administrateur de la base de données.

## Prérequis

- [Docker](https://docs.docker.com/get-docker/) avec Compose v2
- Environ 2,5 Go de mémoire libre pour les trois conteneurs (base de données 0,5 Go, application 1 Go, analyseur 1 Go)
- Pour les photos de justificatifs seulement : Ollama avec un modèle de vision, par exemple `qwen2.5vl:7b`. Sous Linux, Ollama doit écouter sur l'adresse du pont Docker (par exemple `OLLAMA_HOST=172.17.0.1`), car un conteneur ne peut pas joindre sa valeur par défaut, 127.0.0.1

## Lancement

Docker doit être lancé. Ouvrez un terminal et exécutez (sans Git : sur la page GitHub, choisissez **Code** puis **Download ZIP**, décompressez et exécutez seulement la dernière ligne dans ce dossier) :

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

Ouvrez <http://localhost:3170>. Le premier démarrage construit l'application et prend quelques minutes ; les suivants prennent quelques secondes.
Il n'y a rien à remplir : les mots de passe et les clés sont créés pour vous et restent sur votre ordinateur.

La première page propose deux chemins :

- **Explorer avec des données de démonstration** : un an de dépenses inventées, avec du contenu sur chaque page.
- **Commencer avec mes propres chiffres** : créez un identifiant et partez de comptes vides. La démo est alors supprimée.

Tant qu'aucun identifiant n'existe, toute personne qui ouvre la page sur cet ordinateur peut la configurer. Ensuite, la page de configuration vous renvoie vers la connexion.

| | |
|---|---|
| Arrêter | `docker compose down` (vos données restent) |
| Mettre à jour | `git pull`, puis `docker compose up -d --build` |
| Sauvegarder | voir ci-dessous |
| Un autre port | mettez `PORT=8080` dans un fichier nommé `.env` à côté de `docker-compose.yml`, puis `docker compose up -d`. Dans Git Bash, macOS et Linux, `PORT=8080 docker compose up -d` fonctionne aussi |
| Tout supprimer | `docker compose down -v` |

### Sauvegarder et restaurer

Ces commandes fonctionnent de la même façon dans PowerShell, l'invite de commandes, Git Bash, macOS et Linux. Le fichier est écrit dans le conteneur de la base de données puis copié à l'extérieur, de sorte qu'aucun shell ne peut modifier son encodage, et les commandes de base de données passent par `sh -c` pour que Git Bash sous Windows ne puisse pas réécrire le chemin `/tmp`.

Sauvegarder dans `backup.sql` dans ce dossier (copiez-le ensuite en lieu sûr) :

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

Restaurer `backup.sql` (cela remplace ce que l'application contient maintenant) :

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

L'application n'est accessible que depuis votre propre ordinateur.

## Bon à savoir

- Chaque opération garde sa propre devise. Les totaux la convertissent dans la devise principale ; une devise sans taux est refusée à l'import et n'est jamais comptée à 1:1. Les taux sont cotés par rapport à l'euro, donc toute autre paire est convertie en passant par lui. Lorsqu'aucun taux de la Banque centrale européenne n'est enregistré pour un jour, un tableau fixe dans `src/lib/currency.ts` est utilisé.
- Les budgets, les objectifs, les budgets de vacances et les mois du patrimoine net retiennent la devise dans laquelle ils ont été saisis ou enregistrés. Changer la devise principale convertit ce que vous voyez et ne modifie rien de ce qui est enregistré.
- Les traductions ont été faites avec une IA et aucun locuteur natif ne les a vérifiées. Les dates et les nombres suivent la langue ; les totaux en roupies sont groupés en lakh et crore. Les noms que vous avez saisis et les noms présents dans les fichiers de votre banque ne sont jamais traduits. Les catégories par défaut sont enregistrées dans la langue que vous aviez au premier démarrage.
- La connexion est limitée à 5 essais par minute pour une même adresse e-mail et à 10 par minute au total. Cinq mots de passe erronés bloquent le compte pendant 15 minutes. Tous les appelants sur cet ordinateur partagent la limite de 10.
- La déconnexion ne met fin qu'à la session de ce navigateur. Il n'y a pas encore de page pour changer de mot de passe. Un mot de passe oublié ne peut pas être réinitialisé : notez-le.
- Les pages des modules facultatifs restent accessibles par leur adresse quand le module est désactivé. Désactiver un module le masque dans le menu sans rien supprimer.
- Les budgets se fixent par catégorie, sur la page Budgets.
- Les taux de change sont actualisés en arrière-plan. Ils viennent de la Banque centrale européenne et remontent jusqu'à votre opération la plus ancienne, de sorte que chacune est convertie au taux de son propre jour. `npm run fx:update` fait la même chose à la main (`-- --full` pour tous les jours passés). Les pages facultatives de voyage, voiture, déménagement et immobilier convertissent plutôt à un taux actuel.
- Aussi dans l'application : des fichiers joints à une opération, la ventilation d'une opération sur plusieurs catégories, l'annulation d'une exécution de règle, un export CSV du patrimoine net et des suggestions de factures récurrentes.
- Une page qui ne se charge pas affiche une carte d'erreur à l'intérieur du menu. Les détails sont dans `docker compose logs app`.

## Pour les développeurs

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # mettez-y les deux valeurs et un JWT_SECRET à vous
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, nécessite scripts/parser-requirements.txt
```

## Organisation

| Chemin | Contenu |
|---|---|
| `src/app` | pages et routes d'API |
| `src/lib` | logique métier (pure quand c'est possible, avec des tests unitaires) |
| `src/lib/messages` | un fichier par langue, avec le texte anglais comme clé. `node scripts/i18n-keys.mjs de` liste ce qui manque |
| `scripts/` | analyseurs de relevés (Python), mise à jour des taux de change |
| `prisma/` | schéma, migrations, seed |
| `docker/` | scripts de démarrage des conteneurs |
| `tests/` | suites vitest, tests pytest des analyseurs avec des données de test synthétiques |

## Hygiène des données

Les relevés, exports, sauvegardes et dumps ne font jamais partie de ce dépôt (voir `.gitignore`).
Gardez-les en dehors de l'arborescence de travail.
