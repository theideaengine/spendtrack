# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · Português (Brasil) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

Traduzido com IA; se algo for diferente, vale o README em inglês.

Acompanhe o que você gasta. Funciona no seu próprio computador, e seus dados ficam nele.

![A página de visão geral com dados de demonstração: gastos por categoria, metas e próximas contas em volta de um desenho de um pequeno cômodo](screenshot.webp)

Feito pela The Idea Engine. Tecnologias: Next.js 16, React 19, Prisma 7, PostgreSQL 16, Tailwind 4, Recharts e um pequeno serviço em Python que lê extratos.

## O que ele faz

- Transações, categorias, orçamentos mensais, contas recorrentes e regras que organizam as compras em categorias
- Importação de extratos de banco e de cartão (CSV ou PDF). Extratos da Revolut, Wise, American Express e Trading 212 são reconhecidos pelo nome. Qualquer outro CSV é lido por mapeamento de colunas
- Várias moedas, com taxas de câmbio do Banco Central Europeu, saldos por conta e patrimônio
- Uma moeda principal à sua escolha (no primeiro uso ou em Configurações): totais, gráficos e relatórios aparecem nela
- Dez idiomas: English, 简体中文, Español, Português (Brasil), Deutsch, Français, Italiano, 日本語, Русский, हिन्दी. O app abre no idioma do seu navegador; troque no primeiro uso ou em Configurações
- Uma visão geral com visão pessoal e da empresa, tendências, metas e uma checagem de gastos incomuns
- Páginas opcionais que você ativa em Configurações: empresa, comprovantes faltando, viagens de trabalho, férias, carro, aposentadoria, mudança de casa, venda de imóvel
- Leitura da foto de um comprovante com um modelo de visão no seu próprio computador (Ollama)

Tudo no código, nos testes e na demonstração é inventado.

## Conferências na importação

Um extrato que mostra totais ou um saldo corrente precisa bater com eles até o último centavo, ou não é importado. O app mostra o que o extrato indica, o que ele leu e a diferença. Não existe “importar mesmo assim”. Um arquivo que não mostra nada para conferir, como um CSV simples, pode ser importado, e o app avisa que ele não tem totais para conferir.

## O que sai do seu computador

Por padrão, só uma coisa: o app baixa as taxas de câmbio do euro do Banco Central Europeu.

As fotos de comprovantes são lidas por um modelo no Ollama no seu próprio computador. Uma configuração opcional muda isso. Com `RECEIPT_ENGINE=openrouter` e sua própria `OPENROUTER_API_KEY` no `.env`, cada imagem de comprovante é enviada ao openrouter.ai, um serviço de terceiros, e lida lá. Fica desligado a menos que você configure. Extratos nunca são enviados a lugar nenhum.

O leitor de extratos roda em um contêiner que pode acessar serviços no seu computador (para o Ollama). Ele não tem porta publicada. Ele lê arquivos feitos por outras pessoas, então o único segredo que consegue ler é o próprio token de acesso, não as senhas do banco de dados nem a chave de login. O próprio app também não consegue ler a senha de administrador do banco de dados.

## Requisitos

- [Docker](https://docs.docker.com/get-docker/) com Compose v2
- Cerca de 2,5 GB de memória livre para os três contêineres (banco de dados 0,5 GB, app 1 GB, leitor 1 GB)
- Só para fotos de comprovantes: Ollama com um modelo de visão, por exemplo `qwen2.5vl:7b`. No Linux, o Ollama precisa escutar no endereço da ponte do Docker (por exemplo `OLLAMA_HOST=172.17.0.1`), porque um contêiner não alcança o padrão, 127.0.0.1

## Executar

O Docker precisa estar em execução. Abra um terminal e execute (sem Git: na página do GitHub, escolha **Code** e **Download ZIP**, descompacte e execute só a última linha nessa pasta):

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

Abra <http://localhost:3170>. A primeira inicialização compila o app e leva alguns minutos; as seguintes levam segundos.
Não há nada para preencher: senhas e chaves são geradas para você e ficam no seu computador.

A primeira página oferece dois caminhos:

- **Explorar com dados de demonstração**: um ano de gastos inventados, com alguma coisa em cada página.
- **Começar com meus próprios números**: crie um login e comece com tudo vazio. A demonstração é apagada quando você faz isso.

Enquanto o primeiro login não existir, quem abrir a página neste computador pode configurá-lo. Depois disso, a página de configuração inicial leva você para o login.

| | |
|---|---|
| Parar | `docker compose down` (seus dados ficam) |
| Atualizar | `git pull`, depois `docker compose up -d --build` |
| Backup | veja abaixo |
| Outra porta | coloque `PORT=8080` em um arquivo chamado `.env` ao lado do `docker-compose.yml`, depois `docker compose up -d`. No Git Bash, macOS e Linux, `PORT=8080 docker compose up -d` também funciona |
| Apagar tudo | `docker compose down -v` |

### Backup e restauração

Estes comandos funcionam igual no PowerShell, no Prompt de Comando, no Git Bash, no macOS e no Linux. O arquivo é gravado dentro do contêiner do banco de dados e depois copiado para fora, assim nenhum shell consegue mudar a codificação, e os comandos do banco de dados rodam por `sh -c` para que o Git Bash no Windows não reescreva o caminho `/tmp`.

Faça o backup em `backup.sql` nesta pasta (depois copie para um lugar seguro):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

Restaure o `backup.sql` (isto substitui o que o app tem agora):

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

O app só pode ser acessado do seu próprio computador.

## Bom saber

- Cada transação mantém a própria moeda. Os totais a convertem para a moeda principal; uma moeda sem taxa é recusada na importação e nunca é contada 1:1. As taxas são cotadas contra o euro, então qualquer outro par é convertido por meio dele. Quando não há taxa do Banco Central Europeu salva para um dia, é usada uma tabela fixa em `src/lib/currency.ts`.
- Orçamentos, metas, orçamentos de férias e meses de patrimônio lembram a moeda em que foram digitados ou salvos. Mudar a moeda principal converte o que você vê e não altera nada do que está salvo.
- As traduções foram feitas com IA e nenhum falante nativo as revisou. Datas e números seguem o idioma; totais em rúpias são agrupados em lakh e crore. Nomes que você digitou, e nomes nos arquivos do seu banco, nunca são traduzidos. As categorias padrão são salvas no idioma que você tinha no primeiro uso.
- O login é limitado a 5 tentativas por minuto para um mesmo e-mail e a 10 por minuto no total. Cinco senhas erradas bloqueiam a conta por 15 minutos. Todos que acessam neste computador dividem o limite de 10.
- Sair encerra só a sessão deste navegador. Ainda não há uma página para trocar a senha. Uma senha esquecida não pode ser redefinida: anote-a.
- As páginas dos módulos opcionais continuam acessíveis pelo endereço quando o módulo está desativado. Desativar um módulo o esconde do menu e não apaga nada.
- Os orçamentos são definidos por categoria, na página Orçamentos.
- As taxas de câmbio são atualizadas em segundo plano. Elas vêm do Banco Central Europeu e voltam até a sua transação mais antiga, então cada uma é convertida pela taxa do próprio dia. `npm run fx:update` faz o mesmo manualmente (`-- --full` para todos os dias passados). As páginas opcionais de viagens, carro, mudança e imóvel convertem, em vez disso, por uma taxa atual.
- Também no app: arquivos anexados a uma transação, divisão de uma transação entre categorias, desfazer a execução de uma regra, exportação CSV do patrimônio e sugestões de contas recorrentes.
- Uma página que não carrega mostra um cartão de erro dentro do menu. Os detalhes estão em `docker compose logs app`.

## Para desenvolvedores

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # coloque ali os dois valores e um JWT_SECRET seu
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest, precisa de scripts/parser-requirements.txt
```

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `src/app` | páginas e rotas de API |
| `src/lib` | lógica de domínio (pura quando possível, com testes unitários) |
| `src/lib/messages` | um arquivo por idioma, com o texto em inglês como chave. `node scripts/i18n-keys.mjs de` lista o que falta |
| `scripts/` | leitores de extratos (Python), atualização das taxas de câmbio |
| `prisma/` | esquema, migrações, seed |
| `docker/` | scripts de inicialização dos contêineres |
| `tests/` | suítes vitest, testes pytest do leitor com dados sintéticos |

## Higiene de dados

Extratos, exportações, backups e dumps nunca fazem parte deste repositório (veja `.gitignore`).
Guarde-os fora da árvore de trabalho.
