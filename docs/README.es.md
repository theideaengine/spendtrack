# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · Español · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

Traducido con IA; si algo difiere, vale el README en inglés.

Controla lo que gastas. Funciona en tu propio ordenador y tus datos se quedan ahí.

![La página de resumen con datos de prueba: gasto por categoría, objetivos y próximas facturas alrededor de un dibujo de una pequeña habitación](screenshot.webp)

Creado por The Idea Engine. Tecnologías: Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts y un pequeño servicio en Python que lee extractos.

## Qué hace

- Movimientos, categorías, presupuestos mensuales, facturas recurrentes y reglas que clasifican las compras en categorías
- Importación de extractos bancarios y de tarjeta (CSV o PDF). Los extractos de Revolut, Wise, American Express y Trading 212 se reconocen por su nombre. Cualquier otro CSV se lee asignando columnas
- Varias monedas, con tipos de cambio del Banco Central Europeo, saldos por cuenta y patrimonio
- Una moneda principal a tu elección (en el primer inicio o en Ajustes): los totales, gráficos e informes se muestran en ella
- Diez idiomas: English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. La aplicación arranca en el idioma de tu navegador; cámbialo en el primer inicio o en Ajustes
- Un resumen con vista personal y de empresa, tendencias, objetivos y un control de gastos inusuales
- Páginas opcionales que activas en Ajustes: empresa, comprobantes que faltan, viajes de trabajo, vacaciones, coche, pensión, mudanza, venta de inmueble
- Lectura de la foto de un comprobante con un modelo de visión en tu propio ordenador (Ollama)

Todo lo que hay en el código, las pruebas y la demo es inventado.

## Comprobaciones al importar

Un extracto que muestra totales o un saldo acumulado debe coincidir con ellos al céntimo, o no se importa. La aplicación muestra lo que indica el extracto, lo que ha leído y la diferencia. No existe un «importar igualmente». Un archivo que no muestra nada con lo que comparar, como un CSV simple, se puede importar, y la aplicación avisa de que no tiene totales para comprobar.

## Qué sale de tu ordenador

Por defecto, solo una cosa: la aplicación descarga los tipos de cambio del euro del Banco Central Europeo.

Las fotos de comprobantes las lee un modelo en Ollama en tu propio ordenador. Un ajuste opcional cambia eso. Con `RECEIPT_ENGINE=openrouter` y tu propia `OPENROUTER_API_KEY` en `.env`, cada imagen de comprobante se envía a openrouter.ai, un servicio de terceros, y se lee allí. Está desactivado salvo que lo configures. Los extractos nunca se envían a ningún sitio.

El lector de extractos se ejecuta en un contenedor que puede acceder a servicios de tu ordenador (para Ollama). No tiene ningún puerto publicado. Lee archivos creados por otros, así que el único secreto que puede leer es su propio token de acceso, no las contraseñas de la base de datos ni la clave de inicio de sesión. La propia aplicación tampoco puede leer la contraseña de administrador de la base de datos.

## Requisitos

- [Docker](https://docs.docker.com/get-docker/) con Compose v2
- Unos 2,5 GB de memoria libre para los tres contenedores (base de datos 0,5 GB, aplicación 1 GB, lector 1 GB)
- Solo para las fotos de comprobantes: Ollama con un modelo de visión, por ejemplo `qwen2.5vl:7b`. En Linux, Ollama debe escuchar en la dirección del puente de Docker (por ejemplo `OLLAMA_HOST=172.17.0.1`), porque un contenedor no puede llegar a su valor predeterminado, 127.0.0.1

## Ejecutar

Docker tiene que estar en marcha. Abre un terminal y ejecuta (sin Git: en la página de GitHub elige **Code** y **Download ZIP**, descomprime y ejecuta solo la última línea en esa carpeta):

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

Abre <http://localhost:3170>. El primer arranque compila la aplicación y tarda unos minutos; los siguientes tardan segundos.
No hay nada que rellenar: las contraseñas y claves se generan para ti y se quedan en tu ordenador.

La primera página ofrece dos opciones:

- **Explorar con datos de prueba**: un año de gastos inventados, con algo en cada página.
- **Empezar con mis propias cifras**: crea un acceso y empieza con las cuentas vacías. La demo se borra al hacerlo.

Mientras no exista el primer acceso, quien abra la página en este ordenador puede configurarlo. Después, la página de configuración te envía a iniciar sesión.

| | |
|---|---|
| Parar | `docker compose down` (tus datos se conservan) |
| Actualizar | `git pull` y después `docker compose up -d --build` |
| Copia de seguridad | ver más abajo |
| Otro puerto | escribe `PORT=8080` en un archivo llamado `.env` junto a `docker-compose.yml` y después `docker compose up -d`. En Git Bash, macOS y Linux también funciona `PORT=8080 docker compose up -d` |
| Borrar todo | `docker compose down -v` |

### Copia de seguridad y restauración

Estos comandos funcionan igual en PowerShell, el Símbolo del sistema, Git Bash, macOS y Linux. El archivo se escribe dentro del contenedor de la base de datos y luego se copia fuera, así ninguna consola puede cambiar su codificación, y los comandos de la base de datos se ejecutan mediante `sh -c` para que Git Bash en Windows no pueda reescribir la ruta `/tmp`.

Haz una copia de seguridad en `backup.sql` en esta carpeta (después cópiala a un lugar seguro):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

Restaura `backup.sql` (esto sustituye lo que la aplicación tiene ahora):

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

La aplicación solo es accesible desde tu propio ordenador.

## Conviene saber

- Cada movimiento conserva su propia moneda. Los totales lo convierten a la moneda principal; una moneda sin tipo de cambio se rechaza al importar y nunca se cuenta 1:1. Los tipos se cotizan frente al euro, así que cualquier otro par se convierte a través de él. Cuando no hay guardado un tipo del Banco Central Europeo para un día, se usa una tabla fija en `src/lib/currency.ts`.
- Los presupuestos, objetivos, presupuestos de vacaciones y los meses de patrimonio recuerdan la moneda en la que se escribieron o guardaron. Cambiar la moneda principal convierte lo que ves y no cambia nada de lo guardado.
- Las traducciones se hicieron con IA y ningún hablante nativo las ha revisado. Las fechas y los números siguen el idioma; los totales en rupias se agrupan en lakh y crore. Los nombres que escribiste y los de tus archivos del banco nunca se traducen. Las categorías predeterminadas se guardan en el idioma que tenías en el primer inicio.
- El inicio de sesión está limitado a 5 intentos por minuto para una misma dirección de correo y a 10 por minuto en total. Cinco contraseñas erróneas bloquean la cuenta durante 15 minutos. Todos los que acceden desde este ordenador comparten el límite de 10.
- Cerrar sesión solo termina la sesión de este navegador. Todavía no hay una página para cambiar la contraseña. Una contraseña olvidada no se puede restablecer: anótala.
- Las páginas de los módulos opcionales siguen siendo accesibles por su dirección cuando el módulo está desactivado. Desactivar un módulo lo oculta del menú y no borra nada.
- Los presupuestos se fijan por categoría, en la página Presupuestos.
- Los tipos de cambio se actualizan en segundo plano. Vienen del Banco Central Europeo y llegan hasta tu movimiento más antiguo, así que cada uno se convierte al tipo de su propio día. `npm run fx:update` hace lo mismo a mano (`-- --full` para todos los días pasados). Las páginas opcionales de viajes, coche, mudanza e inmueble convierten en cambio con un tipo actual.
- También en la aplicación: archivos adjuntos a un movimiento, división de un movimiento entre categorías, deshacer la ejecución de una regla, exportación CSV del patrimonio y sugerencias de facturas recurrentes.
- Una página que no se carga muestra una tarjeta de error dentro del menú. Los detalles están en `docker compose logs app`.

## Para desarrolladores

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # pon ahí los dos valores y un JWT_SECRET propio
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, necesita scripts/parser-requirements.txt
```

## Estructura

| Ruta | Contenido |
|---|---|
| `src/app` | páginas y rutas de API |
| `src/lib` | lógica de dominio (pura cuando es posible, con pruebas unitarias) |
| `src/lib/messages` | un archivo por idioma, con el texto en inglés como clave. `node scripts/i18n-keys.mjs de` lista lo que falta |
| `scripts/` | lectores de extractos (Python), actualización de tipos de cambio |
| `prisma/` | esquema, migraciones, datos iniciales |
| `docker/` | scripts de arranque de los contenedores |
| `tests/` | suites de vitest, pruebas pytest del lector con datos sintéticos |

## Higiene de datos

Los extractos, exportaciones, copias de seguridad y volcados nunca forman parte de este repositorio (ver `.gitignore`).
Guárdalos fuera del árbol de trabajo.
