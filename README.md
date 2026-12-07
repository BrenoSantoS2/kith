# Kith

O Kith junta a sua rede de relacionamentos — WhatsApp, Instagram, LinkedIn, Google (contatos, agenda e Gmail) e a agenda do celular — num banco local e mostra quem você conhece de verdade: um mapa da rede e um chat que responde coisas como *"como eu chego em fulano?"* olhando as suas conversas.

Roda no seu computador. O banco fica na sua máquina; só o chat fala com uma API externa, e só quando você usa (ver [Privacidade](#privacidade)).

## O que dá pra fazer

- **Mapa** (`/map`): *Profissional* (setores e empresas em volta de você, com os decisores que você conhece), *Social* (os seus grupos, com quem mais importa) e *Social › Expandida* (todo mundo, em grupos ligados a você). Uma busca só acha pessoa, empresa, setor ou círculo.
- **Chat** (`/chat`): pergunte sobre a sua rede. Ele procura caminhos até alguém (inclusive de 2º grau: quem dos seus amigos está em grupo com gente da empresa), lê as suas conversas pra achar contexto, pesquisa na web e escreve a mensagem pronta. Lembra do que aprende sobre você (dá pra ver e apagar em Configurações).
- **Pessoa** (`/contacts/[id]`): canais, mensagens por mês, grupos em comum, quem pode apresentar. Dá pra unir dois contatos que são a mesma pessoa ("unir com…") ou separar.
- **Revisar** (`/matches`): o Kith sugere contatos de fontes diferentes que parecem ser a mesma pessoa; você confirma ou descarta.

## Requisitos

- **macOS** (o WhatsApp é lido do banco do WhatsApp Desktop pro Mac).
- **Node.js 20+** e **pnpm**.
- **WhatsApp Desktop** instalado e sincronizado, se quiser o WhatsApp.
- Para usar o chat: **conta do Kith** ou **chave da API da Anthropic** ([console.anthropic.com](https://console.anthropic.com/settings/keys)).

## Instalar e rodar

```bash
git clone https://github.com/henriquegpb/kith.git
cd kith
pnpm install
pnpm dev          # http://localhost:3000
```

Pra usar no dia a dia (mais rápido que o modo de desenvolvimento):

```bash
pnpm build && pnpm start
```

Os dados ficam em `data/kith.db`. **Recomendado:** guarde fora da Mesa e dos Documentos se eles sincronizam com o iCloud (ver [Privacidade](#privacidade)):

```bash
KITH_DATA_DIR=~/Library/Application\ Support/Kith pnpm start
```

A chave da API vai em **Configurações** (fica só no seu banco) ou na variável `ANTHROPIC_API_KEY`.

### Usar sem conta

Para abrir o mapa, importar dados e consultar contatos sem Google ou chave da Anthropic, inicie em modo local:

```bash
KITH_LOCAL_MODE=1 pnpm dev --hostname 127.0.0.1 --port 47610
```

Abra <http://127.0.0.1:47610>. O modo local não cria um login nem habilita o chat de IA sem credenciais. Mantenha o servidor em `127.0.0.1`: as rotas da API local não exigem autenticação.

## Importar a sua rede

Pela página **Importar** (`/import`) ou pela linha de comando (`pnpm run import`; `pnpm import` sozinho é outro comando do pnpm). Reimportar é seguro: nada duplica.

| Fonte | Como conseguir | Comando |
|---|---|---|
| **WhatsApp** | Nada a baixar: o Kith lê o banco do WhatsApp Desktop. O terminal (ou o app que roda o Kith) precisa de **Acesso Total ao Disco** em Ajustes › Privacidade e Segurança. | `pnpm run import whatsapp` |
| **Instagram** | instagram.com › Sua atividade › Baixar suas informações (formato JSON ou HTML). Chega em horas ou dias; extraia a pasta. | `pnpm run import instagram ~/Downloads/instagram-xxx` |
| **LinkedIn** | linkedin.com › Configurações › Privacidade dos dados › Obter uma cópia dos seus dados (conexões, mensagens, perfil). Extraia a pasta. | `pnpm run import linkedin ~/Downloads/Basic_LinkedInDataExport_xx` |
| **Google** | [takeout.google.com](https://takeout.google.com): Contatos, Agenda e Gmail. Do Gmail o Kith lê só os cabeçalhos (quem, quando), não o corpo. | `pnpm run import google ~/Downloads/Takeout` |
| **Agenda do celular** | No iPhone: Contatos › Listas › exportar (`.vcf`). | `pnpm run import vcard ~/Downloads/contatos.vcf` |

Sem WhatsApp Desktop, dá pra importar conversas exportadas uma a uma pelo celular (*Exportar conversa*): `pnpm run import whatsapp "~/Downloads/WhatsApp Chat - Fulano.zip" --me "Seu Nome"`.

Flags: `--me` (seu nome, quando a detecção automática não basta), `--date-format dmy|mdy` (conversa exportada), `--db caminho`.

## Privacidade

Isto é o que o Kith guarda e o que sai da máquina. Leia antes de importar.

**Fica no seu computador** (`data/kith.db`, ou `KITH_DATA_DIR`):
- contatos, telefones, emails, grupos e quem está em cada um;
- quando cada mensagem foi trocada e com quem;
- **o texto das mensagens do WhatsApp e do direct do Instagram** (pra busca e pro chat);
- a memória do chat e as suas correções (uniões, nomes de círculo).

O banco **não é criptografado**. Se a pasta do Kith estiver dentro de uma pasta sincronizada (Mesa e Documentos no iCloud, Dropbox, Google Drive), as suas conversas sobem pra nuvem junto: use `KITH_DATA_DIR` fora delas. Nunca coloque `data/` no git (já está no `.gitignore`).

**Sai da máquina, só quando você usa o chat:**
- pra API da Anthropic: a sua pergunta e o que as ferramentas acharam pra responder — nome, cargo, empresa, contagens, datas e **trechos de conversas** que o chat buscou. Nunca o histórico inteiro;
- pra busca na web (pela API): só nome, empresa e cargo de quem está sendo pesquisado.

**Logos de empresa** (opcional, ver abaixo): o navegador pede o logo direto ao provedor, com o nome ou domínio da empresa. Nunca dado de pessoa.

As conversas incluem mensagens de outras pessoas, que não escolheram estar no Kith. Use pra você, com cuidado com o que compartilha.

## Como o mapa é calculado

Depois de cada importação o Kith recalcula tudo sozinho (`db/mapping.ts`, sem IA):

- **Camadas:** *próximo* (vocês trocam mensagem direto), *conhecido* (tem nome e divide grupo pequeno, agenda, LinkedIn ou segue mútuo no Instagram) e *periferia* (o resto).
- **Círculos:** cada grupo pequeno (até 60 pessoas) é um círculo, só com quem está nele hoje (quem saiu do grupo não entra). Dois grupos só viram um círculo quando são praticamente o mesmo grupo (mesmas pessoas, com 10% de folga). Grupos grandes viram *comunidades*.
- **Mesma pessoa em várias fontes:** unida por telefone ou email iguais, e por nome quando não há dúvida. Os casos incertos vão pro *Revisar*. Uma união que você confirma vale sempre, até entre dois contatos da mesma fonte.
- O dono da conta é detectado (está em quase todos os grupos) e fica fora do mapa.
- Renomear ou esconder um círculo e as suas uniões sobrevivem a reimportações.

## Logos de empresa

Cada empresa tenta, nesta ordem: logo local (`public/logos`), as bibliotecas abertas [Simple Icons](https://simpleicons.org) e `@iconify-json/logos` (empacotadas, sem rede), [Brandfetch](https://brandfetch.com/developers) pelo domínio e [Logo.dev](https://logo.dev) pelo nome. Sem nenhum, iniciais.

Os provedores são opcionais: copie `.env.example` pra `.env.local` e preencha as chaves públicas. Logo errado: defina o domínio na página da empresa.

## Desenvolvimento

```bash
pnpm test         # testes (fixtures de todas as fontes, idempotência, mapa, chat)
pnpm typecheck
```

- `importers/`: um importador por fonte, todos escrevendo pelo mesmo `Store`.
- `db/`: esquema, migração automática, pessoas unificadas (`people.ts`) e mapa (`mapping.ts`).
- `lib/chat/`: o agente do chat (`agent.ts`), as ferramentas sobre o banco (`tools.ts`, `messages.ts`) e a memória.
- `app/`: as telas (Next.js). Tema claro e escuro pelos tokens em `app/kith-tokens.css`.

## Licença

[AGPL-3.0](LICENSE). Pode usar, modificar e redistribuir; se oferecer o Kith (ou uma versão modificada) como serviço pela rede, o código dessa versão precisa ser aberto também.
