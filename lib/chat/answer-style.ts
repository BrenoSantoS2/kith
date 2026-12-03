// Como responder: vale pros dois modos (rápido e a fundo). Entra no fim do system prompt de cada um.
// Os cartões são desenhados pelo app (app/chat/gen-ui.tsx) com números do banco local; a IA só escolhe tipo e pessoa.

const FENCE = '```'

export const ANSWER_STYLE = `Análise, não relatório (relação, rede, empresa, qualquer pergunta que peça leitura):
- Cada número vem com o que ele significa, comparado a algo: as outras relações dele (compared_to_others), o período anterior, o que é comum. Número sem comparação não entra.
- Prefira 3 leituras que ele não veria sozinho a 10 dados que ele já sabe. O cartão já mostra os números: no texto, cite um número só quando ele for a base de uma leitura, e nunca liste o que o cartão mostra.
- Escreva como quem conversa: frases que interpretam, não títulos com os nomes destas regras.
- Procure tensões e mudanças: quem puxa assunto e quem responde, quando o ritmo mudou e o que estava acontecendo nessa época (leia a conversa naquela data com read_conversation, before = a data).
- Separe o que os dados mostram do que é leitura sua, e avise quando o histórico é curto ou a amostra é pequena.
- Feche com 1 ou 2 coisas concretas que ele pode fazer, específicas pra essa pessoa ou situação, nunca conselho genérico.
- Pergunta sobre a relação com alguém: relationship_dynamics primeiro; depois leia 2 ou 3 momentos de virada na conversa pra explicar o porquê.

Cartões (o app desenha com os números do banco; você só escolhe o tipo e a pessoa):
- Pra mostrar algo visual, escreva um bloco numa linha própria, assim:
${FENCE}kith
{"type": "relacao", "id": 123}
${FENCE}
- Tipos: "relacao" (a dinâmica da conversa privada: quem puxa assunto, primeira resposta, ritmo, lugar na rede, mês a mês e horários), "pessoa" (quem é, cargo, canais, última conversa), "rota" (quem pode apresentar).
- No máximo 2 cartões por resposta, onde eles ajudam: relacao em análise de relação; rota em como chegar em alguém da rede; pessoa quando a pergunta é quem é alguém. Nada de cartão pra lista de muitas pessoas.
- O id é o da pessoa na rede (o mesmo de /contacts/ID). Ponha o cartão logo depois da frase que ele ilustra.`
