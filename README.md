# Kith

Uma rede de relacionamentos que você monta à mão. Você cadastra as pessoas que importam e o Kith mostra tudo num mapa. Para cada pessoa dá para registrar:

- o link do LinkedIn, que fica guardado só como link;
- empresa, cargo, setores e círculos;
- proximidade, experiência, alcance da rede, acesso a capital e tipo de relação;
- notas e anotações de cada contato.

Não há importação nem integração. Nada é buscado no LinkedIn. A IA só entra quando você usa o chat (abaixo).

- **Mapa** (`/map`) tem três visões:
  - *Profissional*: setores e empresas em volta de você.
  - *Social*: os seus círculos.
  - *Expandida*: todo mundo agrupado.

  A busca acha pessoa, empresa, setor ou círculo. Setor que você escreveu à mão também vira seção no Profissional, mesmo sem empresa: quem não tem empresa aparece num card "Sem empresa" dentro do setor.

  **Nova pessoa** cadastra sem sair do mapa. Se um setor, empresa ou círculo estiver selecionado, ele já vem marcado na ficha.

  **Perguntar à IA** abre um chat: você descreve uma situação ("preciso de alguém que me apresente a um fundo de VC") e ele indica quem da sua rede pode ajudar, explicando por quê. Os nomes citados abrem a pessoa no mapa. A cada pergunta, as fichas (com notas e histórico de contatos) vão para o OpenCode Go, na sua assinatura (modelo DeepSeek V4.1 Flash, que pelo OpenCode não retém os dados). A conversa fica só na aba do navegador; nada dela é gravado no banco.
- **Minha rede** (`/network`) tem a lista, o cadastro e a ficha de cada pessoa, com o histórico de contatos.
- **Configurações** (`/settings`) baixa um backup de tudo em JSON.

Os dados ficam num Postgres (Supabase). O app é protegido por uma senha só sua.

## Publicar (Supabase + Vercel)

1. **Banco.** Crie um projeto no [Supabase](https://supabase.com).
   - Em *Connect › Connection string*, copie a do **Transaction pooler** (porta 6543).
   - Troque `[YOUR-PASSWORD]` pela senha do banco.
   - Não é preciso criar tabelas: o app cria `person` e `interaction` sozinho na primeira consulta.
   - O app também liga RLS nas duas tabelas, então a API REST do Supabase, que usa a chave anon, não lê nada.
2. **Seus dados atuais** (opcional, se você usava a versão local):
   ```bash
   DATABASE_URL='postgresql://...' pnpm db:migrate-local            # simula e mostra quantas pessoas vão
   DATABASE_URL='postgresql://...' pnpm db:migrate-local -- --write # grava
   ```
   O script lê o banco local antigo (`~/Library/Application Support/Kith/kith.db`) só para leitura. Ele só grava num Postgres vazio, e grava tudo numa transação só.
3. **Vercel.** Importe este repositório e configure as variáveis:

   | Variável | O que é |
   |---|---|
   | `DATABASE_URL` | a connection string do passo 1 |
   | `KITH_PASSWORD` | a senha para entrar, com 12 caracteres ou mais |
   | `KITH_SESSION_SECRET` | um segredo aleatório com 32 caracteres ou mais, que assina o cookie de login. Gere com `openssl rand -base64 48` |
   | `OPENCODE_API_KEY` | opcional: a chave da sua conta OpenCode (assinatura Go), para o chat de IA. Sem ela, o resto funciona e o chat avisa que falta a chave |

   Publicado sem `KITH_PASSWORD`, o app fica fora do ar (503). Ele não abre sem senha.

Para trocar a senha, mude `KITH_PASSWORD` na Vercel e publique de novo. Todas as sessões abertas caem. O login dura 30 dias.

## Rodar no computador

```bash
pnpm install
cp .env.example .env.local   # preencha DATABASE_URL (pode ser o mesmo Supabase)
pnpm dev
```

No computador, o chat de IA usa `OPENCODE_API_KEY` do `.env.local`.

Em `pnpm dev` sem `KITH_PASSWORD`, o app abre sem pedir senha. Com `KITH_PASSWORD` e `KITH_SESSION_SECRET` no `.env.local`, ele pede a senha como na versão publicada.

## Segurança

- **Proxy.** Toda página e toda rota de API passa por `proxy.ts`. Sem sessão válida, a página leva para `/login` e a API responde 401. As rotas conferem a sessão de novo antes de tocar no banco (`lib/session.ts`).
- **Cookie.** É `HttpOnly`, `Secure` e `SameSite=Lax`, assinado com HMAC. A chave deriva da senha e do segredo, então trocar qualquer um dos dois invalida o cookie.
- **Escrita.** Pedidos de escrita com `Origin` de outro site são recusados (403).
- **Indexação e frames.** O app avisa aos buscadores para não indexá-lo e não pode ser aberto dentro de um frame em outro site.

## Desenvolvimento

```bash
pnpm test        # inclui um Postgres de verdade em memória (PGlite)
pnpm typecheck
```

- `lib/db.ts`: conexão (postgres.js) e schema.
- `lib/manual-network.ts`: validação e consultas da rede.
- `lib/auth.ts`, `lib/session.ts` e `proxy.ts`: login.
- `lib/ai-chat.ts` e `app/api/network/chat/route.ts`: o chat de IA (monta as fichas, chama o OpenCode Go no formato OpenAI Chat Completions e devolve a resposta em streaming).
- `lib/manual-map.ts`: transforma as fichas no modelo que o mapa desenha (`lib/map-graph.ts`, `lib/pro-graph.ts`, `lib/people-layout.ts`).
- `app/`: as telas (Next.js). O tema claro e escuro vem dos tokens em `app/kith-tokens.css`.

## Licença

[AGPL-3.0](LICENSE).
