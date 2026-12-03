'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowsClockwise, CaretDown, FileArrowDown, GearSix, LinkSimple, WarningCircle } from '@phosphor-icons/react'
import { GlidePillTabs } from '@/components/microkit/glide-pill-tabs'
import './import.css'
import { useOs, type Os } from '../shell/platform'

export type Last = { at: string; status: string; stats: Record<string, number>; errors: { msg: string }[]; path: string } | null
export type Source = { key: string; logo: string; label: string; hint: string; placeholder: string; brand: string }
/** Fonte conectada por conta (Granola): de quem é a conta, última sincronização e o último erro. */
export type Conn = { connected: boolean; email: string | null; syncedAt: string | null; error: string | null }

/** Nome humano de cada contador do importador (o que não estiver aqui aparece cru). */
const STAT_LABEL: Record<string, string> = {
  contacts: 'contatos', threads: 'conversas', interactions: 'interações', errors: 'erros', photos: 'fotos',
  address_book: 'na agenda do WhatsApp', skipped_sessions: 'conversas ignoradas', groups: 'grupos', chats_1to1: 'conversas 1:1',
  lid_resolved: 'IDs ocultos resolvidos', self_detected: 'você detectado', group_memberships: 'participações em grupo',
  former_memberships: 'saíram de grupos', texts: 'mensagens com texto', skipped_duplicates: 'duplicadas ignoradas',
  messages_1to1: 'mensagens 1:1', group_messages: 'mensagens em grupo', skipped_system_messages: 'avisos de sistema ignorados',
  txt_messages: 'mensagens', connections: 'conexões', messages: 'mensagens', migrated_urls: 'URLs migradas', aliased_by_name: 'perfis reconhecidos pelo nome',
  followers: 'seguidores', following: 'seguindo', mutual: 'mútuos', dm_threads: 'conversas', dm_messages: 'mensagens', dm_linked: 'DMs ligadas a perfis',
  cards: 'cartões', phones: 'telefones', emails: 'emails', contacts_cards: 'contatos', meetings: 'reuniões', meetings_too_big: 'reuniões grandes ignoradas',
  meetings_declined: 'reuniões recusadas', meetings_without_people: 'notas sem convidados', meetings_cancelled: 'reuniões canceladas',
  skipped_reactions: 'reações ignoradas', calls: 'ligações atendidas', missed_calls: 'ligações sem resposta', calls_unknown: 'ligações sem número',
  call_minutes: 'minutos de ligação', facetime: 'FaceTimes', telegram_contacts: 'contatos do Telegram', skipped_chats: 'canais e bots ignorados',
  friends: 'amigos no Facebook', emails_junk: 'spam e lixeira ignorados', meetings_not_mine: 'reuniões de outra agenda', emails_sent: 'emails enviados', emails_received: 'emails recebidos',
  emails_bulk: 'newsletters/automáticos ignorados', emails_mass: 'disparos ignorados', emails_no_date: 'emails sem data', removed_automated: 'automáticos limpos',
}
const HIDDEN = new Set(['me_detected', 'me_emails', 'self_detected', 'contacts'])
/** O que entra no resumo de uma linha, em ordem de preferência. */
const SUMMARY = ['threads', 'interactions', 'connections', 'messages', 'dm_messages', 'mutual', 'meetings', 'emails_sent', 'groups', 'cards']

// Como conseguir os dados de cada fonte: passos numerados, um conjunto por jeito de importar.
// O último passo é a ação: soltar o arquivo aqui (ou clicar pra escolher) ou conectar o WhatsApp Desktop.
type Method = {
  id: string; label: string; steps: React.ReactNode[]; finish: 'drop' | 'desktop' | 'connect'; drop?: string; accept?: string
  /** 'desktop': o texto do botão na primeira vez e depois (lê direto do Mac) */
  first?: string; again?: string
}
// abre direto em Ajustes do Sistema › Privacidade e Segurança › Acesso Total ao Disco
const DISK_ACCESS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'
const ext = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>
/** O passo do Acesso Total ao Disco, igual pra todas as fontes que o Kith lê direto do Mac. */
const diskStep = <>Dê <b>Acesso Total ao Disco</b> pro Kith: {ext(DISK_ACCESS, 'abra os Ajustes')} e ligue o Kith na lista (se não aparecer, clique em + e escolha o Kith em Aplicativos). Se você já deu pro WhatsApp, já está feito.</>
const GUIDES: Record<string, Method[]> = {
  whatsapp: [
    { id: 'desktop', label: 'WhatsApp Desktop · automático', finish: 'desktop', steps: [
      <>Instale o {ext('https://www.whatsapp.com/download', 'WhatsApp pro Mac')} e entre com o QR code do celular.</>,
      <>Espere as conversas sincronizarem. Na primeira vez, pode levar alguns minutos.</>,
      <>Dê <b>Acesso Total ao Disco</b> pro Kith: {ext(DISK_ACCESS, 'abra os Ajustes')}, ligue o Kith na lista (se ele não aparecer, clique em + e escolha o Kith em Aplicativos) e reabra o Kith quando o Mac pedir. É o que deixa ele ler as conversas no seu Mac.</>,
    ] },
    { id: 'export', label: 'Exportar conversa · uma por vez', finish: 'drop', drop: 'Solte aqui o .zip da conversa (dá pra soltar vários)', accept: '.zip,.txt', steps: [
      <>No celular, abra a conversa, toque no nome e em <b>Exportar conversa</b> › <b>Sem mídia</b>.</>,
      <>Mande o .zip pro Mac, por AirDrop ou email.</>,
    ] },
  ],
  linkedin: [
    { id: 'zip', label: 'Arquivo do LinkedIn', finish: 'drop', drop: 'Solte aqui o .zip do LinkedIn (ou a pasta extraída)', accept: '.zip', steps: [
      <>No LinkedIn, vá em <b>Configurações › Privacidade dos dados › Obter uma cópia dos seus dados</b>.</>,
      <>Escolha <b>o arquivo maior</b> (traz conexões e mensagens) e peça.</>,
      <>O LinkedIn manda <b>dois emails</b>: o primeiro chega rápido e só tem o seu perfil. Use <b>o segundo</b>, o arquivo completo (<b>Complete_…</b>), que chega em até 24 horas.</>,
    ] },
  ],
  instagram: [
    { id: 'zip', label: 'Arquivo do Instagram', finish: 'drop', drop: 'Solte aqui o .zip do Instagram (ou a pasta extraída)', accept: '.zip', steps: [
      <>No Instagram, abra <b>Central de Contas › Suas informações e permissões › Baixar suas informações</b>.</>,
      <>Peça <b>todo o período</b> no formato <b>JSON</b>. O link chega por email em algumas horas, às vezes dias.</>,
    ] },
  ],
  google: [
    { id: 'takeout', label: 'Google Takeout', finish: 'drop', drop: 'Solte aqui os .zip do Takeout, todos de uma vez (ou a pasta extraída)', accept: '.zip', steps: [
      <>Abra o {ext('https://takeout.google.com', 'Google Takeout')} e clique em <b>Desmarcar tudo</b>.</>,
      <>Marque <b>Contatos</b>, <b>Agenda</b> e <b>Gmail</b> e crie a exportação. O link chega por email. Do Gmail, o Kith só lê quem mandou, pra quem e quando.</>,
    ] },
  ],
  imessage: [
    { id: 'mac', label: 'App Mensagens do Mac', finish: 'desktop', first: 'ler o iMessage', again: 'atualizar o iMessage', steps: [
      <>No Mac, abra o app <b>Mensagens</b> e entre com o seu Apple ID. Pra trazer as conversas do iPhone, ligue <b>Mensagens no iCloud</b> (Mensagens › Ajustes › iMessage).</>,
      <>Entram o iMessage e os SMS que aparecem no Mac. O texto fica só aqui; o nome de cada pessoa vem da sua agenda e do WhatsApp.</>,
      diskStep,
    ] },
  ],
  macmail: [
    { id: 'mac', label: 'App Mail do Mac', finish: 'desktop', first: 'ler o Mail', again: 'atualizar o Mail', steps: [
      <>Funciona com as contas que estão no app <b>Mail</b> do Mac (Gmail, Outlook, iCloud…). Se ainda não usa, adicione em <b>Mail › Ajustes › Contas</b> e espere ele baixar os emails.</>,
      <>Do email, o Kith só lê quem mandou, pra quem e quando, nunca o texto. Newsletters e remetentes automáticos ficam de fora.</>,
      diskStep,
    ] },
  ],
  maccal: [
    { id: 'mac', label: 'App Calendário do Mac', finish: 'desktop', first: 'ler a agenda', again: 'atualizar a agenda', steps: [
      <>Funciona com as agendas que estão no app <b>Calendário</b> do Mac (Google, Outlook, iCloud). Se faltar alguma, adicione em <b>Calendário › Ajustes › Contas</b>.</>,
      <>Entram as reuniões em que você estava, com quem foi convidado. Reunião conta como encontro; as recusadas e as com mais de 15 pessoas ficam de fora.</>,
      diskStep,
    ] },
  ],
  calls: [
    { id: 'mac', label: 'Ligações do iPhone no Mac', finish: 'desktop', first: 'ler as ligações', again: 'atualizar as ligações', steps: [
      <>No iPhone, ligue <b>Ajustes › Telefone › Ligações em Outros Dispositivos</b> e escolha este Mac (os dois com o mesmo Apple ID).</>,
      <>Entram as ligações e os FaceTimes: quem ligou, quando e quanto tempo. Ligação atendida conta como encontro.</>,
      diskStep,
    ] },
  ],
  fireflies: [
    { id: 'key', label: 'Chave de API do Fireflies', finish: 'connect', steps: [
      <>No {ext('https://app.fireflies.ai', 'Fireflies')}, abra <b>Integrations › Fireflies API</b> (ou <b>Settings › Developer Settings</b>) e copie a sua chave de API.</>,
      <>Cole aqui embaixo. A chave fica só no seu computador. O Kith traz quem estava em cada reunião e, no chat, lê o resumo na hora.</>,
    ] },
  ],
  fathom: [
    { id: 'key', label: 'Chave de API do Fathom', finish: 'connect', steps: [
      <>No {ext('https://fathom.video', 'Fathom')}, abra <b>User Settings › API Access</b> e gere uma chave de API.</>,
      <>Cole aqui embaixo. A chave fica só no seu computador. O Kith traz quem estava em cada reunião e, no chat, lê o resumo na hora.</>,
    ] },
  ],
  outlook: [
    { id: 'conta', label: 'Conta da Microsoft', finish: 'connect', steps: [
      <>Clique em <b>conectar</b> e entre com a sua conta da Microsoft (Outlook.com, Hotmail ou a do trabalho) no navegador.</>,
      <>O Kith traz quem estava nas suas reuniões e quem trocou email com você (só remetente, destinatários e data; nunca o texto). Os emails da caixa "Outros" ficam de fora.</>,
      <>Em conta de empresa, o administrador pode precisar aprovar o Kith antes. Se aparecer esse aviso, peça pro TI aprovar o app "Kith".</>,
    ] },
  ],
  telegram: [
    { id: 'export', label: 'Exportar do Telegram Desktop', finish: 'drop', drop: 'Solte aqui a pasta do export (ou o result.json)', accept: '.json,.zip', steps: [
      <>Instale o {ext('https://desktop.telegram.org', 'Telegram Desktop')} (o app do computador) e entre na sua conta.</>,
      <>Vá em <b>Ajustes › Avançado › Exportar dados do Telegram</b>. Marque <b>Lista de contatos</b>, <b>Conversas pessoais</b> e <b>Grupos privados</b>, escolha o formato <b>JSON</b> e exporte.</>,
    ] },
  ],
  messenger: [
    { id: 'zip', label: 'Arquivo do Facebook', finish: 'drop', drop: 'Solte aqui o .zip do Facebook (ou a pasta extraída)', accept: '.zip,.json', steps: [
      <>No Facebook, abra <b>Central de Contas › Suas informações e permissões › Baixar suas informações</b>.</>,
      <>Escolha <b>Mensagens</b> e <b>Amigos</b>, <b>todo o período</b>, formato <b>JSON</b>. O link chega por email.</>,
      <>As conversas criptografadas (o padrão do Messenger desde 2024) não vêm nesse pacote: baixe pelo próprio Messenger, nas configurações de privacidade (armazenamento seguro das mensagens), e solte aqui também.</>,
    ] },
  ],
  granola: [
    { id: 'mcp', label: 'Conta do Granola', finish: 'connect', steps: [
      <>Clique em <b>conectar</b> e entre com a sua conta do Granola no navegador. Depois é só voltar pro Kith.</>,
      <>O Kith traz quem estava em cada reunião (pelo email, que junta com as outras fontes) e se atualiza sozinho. O resumo de uma reunião ele busca na hora, quando você pergunta no chat.</>,
      <>No plano grátis do Granola entram as reuniões dos últimos 30 dias; nos pagos, todas. Em conta Enterprise, o admin do Granola precisa liberar o acesso por MCP antes.</>,
    ] },
  ],
  vcard: [
    { id: 'vcf', label: 'Contatos do Mac', finish: 'drop', drop: 'Solte aqui o arquivo .vcf', accept: '.vcf', steps: [
      <>No Mac, abra o app <b>Contatos</b> (ele já traz os contatos do iPhone pelo iCloud).</>,
      <>Selecione todos (⌘A) e vá em <b>Arquivo › Exportar › Exportar vCard</b>. Pra levar as fotos, ligue <b>Exportar fotos</b> nos Ajustes do Contatos, em vCard.</>,
    ] },
  ],
}

/** No Windows: o WhatsApp só pelas conversas exportadas (o banco do WhatsApp lá é criptografado) e os contatos do
 *  iPhone pelo iCloud.com (o app Contatos é do Mac). O resto é igual. */
function guidesFor(key: string, os: Os): Method[] {
  if (os !== 'windows') return GUIDES[key] ?? []
  if (key === 'whatsapp') return [
    { id: 'export', label: 'Exportar conversa · uma por vez', finish: 'drop', drop: 'Solte aqui o .zip da conversa (dá pra soltar vários)', accept: '.zip,.txt', steps: [
      <>No celular, abra a conversa, toque no nome e em <b>Exportar conversa</b> › <b>Sem mídia</b>.</>,
      <>Mande o .zip pro computador (por email, por exemplo). Comece pelas pessoas com quem você mais fala.</>,
    ] },
  ]
  if (key === 'vcard') return [
    { id: 'vcf', label: 'Contatos do iCloud', finish: 'drop', drop: 'Solte aqui o arquivo .vcf', accept: '.vcf', steps: [
      <>Entre em {ext('https://www.icloud.com/contacts', 'icloud.com/contacts')} com o seu Apple ID (é onde ficam os contatos do iPhone).</>,
      <>Selecione todos (Ctrl+A) e, no menu da engrenagem, clique em <b>Exportar vCard</b>.</>,
    ] },
  ]
  return GUIDES[key] ?? []
}

// App de Mac: a ponte do preload (desktop/preload.cjs) dá o caminho real do arquivo solto, pra ler no lugar.
type KithDesktop = { pathForFile?: (file: File) => string }
const desktop = () => (globalThis as unknown as { kithDesktop?: KithDesktop }).kithDesktop

/** Arquivos de um item solto (pasta inteira, recursiva), com o caminho relativo de cada um. */
async function collect(entry: FileSystemEntry, prefix = ''): Promise<{ file: File; rel: string }[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej))
    return [{ file, rel: prefix + entry.name }]
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const all: FileSystemEntry[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
    if (!batch.length) break
    all.push(...batch)
  }
  return (await Promise.all(all.map((e) => collect(e, `${prefix}${entry.name}/`)))).flat()
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const full = (n: number) => n.toLocaleString('pt-BR')

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), 'minute')
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour')
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day')
  return rtf.format(-Math.round(s / (86400 * 30)), 'month')
}

/** A altura do card acompanha o conteúdo deslizando (trocar de aba, abrir o caminho, mensagens), em vez de pular. */
function useSmoothHeight(outer: React.RefObject<HTMLElement | null>, inner: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = outer.current, body = inner.current
    if (!box || !body) return
    const chrome = box.offsetHeight - body.offsetHeight // padding + borda do card
    let last = body.offsetHeight
    let anim: Animation | null = null
    // o observador roda depois do layout e antes da pintura: o salto de altura nunca chega à tela
    const ro = new ResizeObserver(() => {
      const next = body.offsetHeight
      if (Math.abs(next - last) < 1) return
      const from = anim ? box.offsetHeight : last + chrome // no meio de outra animação, parte de onde ela está
      last = next
      anim?.cancel()
      anim = null
      box.style.overflow = ''
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      box.style.overflow = 'clip' // só enquanto anima: o conteúdo novo não vaza pela borda de baixo
      const a = box.animate([{ height: `${from}px` }, { height: `${next + chrome}px` }], { duration: 340, easing: 'cubic-bezier(.32, .72, 0, 1)' })
      anim = a
      a.finished.then(() => { if (anim === a) { anim = null; box.style.overflow = '' } }, () => {})
    })
    ro.observe(body)
    return () => { ro.disconnect(); anim?.cancel() }
  }, [outer, inner])
}

export default function ImportCard({ source, count, last, conn }: { source: Source; count: number; last: Last; conn?: Conn }) {
  const router = useRouter()
  const [path, setPath] = useState(last?.path && source.key !== 'whatsapp' ? last.path : '')
  const [me, setMe] = useState('')
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const [config, setConfig] = useState(false)
  const os = useOs()
  const methods = guidesFor(source.key, os)
  const [methodId, setMethodId] = useState(methods[0]?.id)
  const method = methods.find((m) => m.id === methodId) ?? methods[0]
  const wrap = useRef<HTMLDivElement>(null)
  const errWrap = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useSmoothHeight(card, body)
  const [errOpen, setErrOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [msg, setMsgState] = useState<{ text: string; code?: string } | null>(null)
  const setMsg = (text: string | null, code?: string) => setMsgState(text ? { text, code } : null)
  const dragDepth = useRef(0)
  useEffect(() => {
    if (!errOpen) return
    const out = (e: PointerEvent) => { if (!errWrap.current?.contains(e.target as Node)) setErrOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setErrOpen(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [errOpen])
  // fecha o popover ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!details) return
    const out = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setDetails(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDetails(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [details])

  async function run(input: { path?: string; paths?: string[]; uploadId?: string }) {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: source.key, ...input, me }) })
      if (!r.ok) {
        const body = (await r.json().catch(() => null)) as { error?: string; code?: string } | null
        setMsg(body?.error ?? 'não deu pra importar', body?.code)
      }
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  /** No app de Mac: lê os arquivos no lugar. Devolve false se não estiver no app (aí sobe pro servidor local). */
  function runFromPaths(files: File[]) {
    const pathFor = desktop()?.pathForFile
    if (!pathFor) return false
    const paths = files.map((f) => { try { return pathFor(f) } catch { return '' } }).filter(Boolean)
    if (!paths.length) return false
    void run({ paths })
    return true
  }

  async function uploadAndRun(list: Promise<{ file: File; rel: string }[]>) {
    setBusy(true); setMsg('lendo os arquivos…')
    try {
      const files = await list
      const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20)
      for (let i = 0; i < files.length; i++) {
        setMsg(`enviando ${i + 1} de ${files.length}…`)
        const r = await fetch(`/api/import/upload?id=${id}&rel=${encodeURIComponent(files[i].rel)}`, { method: 'POST', body: files[i].file })
        if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'não deu pra enviar')
      }
      setBusy(false)
      await run({ uploadId: id })
    } catch (err) {
      setMsg((err as Error).message)
      setBusy(false)
    }
  }

  // arrastar e soltar (no card inteiro) e escolher pelo clique
  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    dragDepth.current = 0; setDragging(false)
    if (busy) return
    if (runFromPaths(Array.from(e.dataTransfer.files))) return
    // (os itens precisam ser lidos agora, antes de qualquer await)
    const entries = Array.from(e.dataTransfer.items).map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x)
    if (entries.length) void uploadAndRun(Promise.all(entries.map((en) => collect(en))).then((l) => l.flat()))
  }
  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length || busy) return
    if (runFromPaths(files)) return
    void uploadAndRun(Promise.resolve(files.map((file) => ({ file, rel: file.name }))))
  }
  const dragProps = {
    onDragEnter: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); dragDepth.current++; setDragging(true) },
    onDragOver: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
    onDragLeave: () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) },
    onDrop,
  }

  const state = !last ? 'off' : last.status === 'ok' ? 'on' : last.status === 'failed' ? 'failed' : 'warn'
  const stateLabel = { off: 'desligado', on: 'ativo', warn: 'com erros', failed: 'falhou' }[state]
  const stats = last ? Object.entries(last.stats).filter(([k, v]) => v && !HIDDEN.has(k)) : []
  const summary = SUMMARY.filter((k) => last?.stats[k]).slice(0, 2)
  const byPath = !ACCOUNT[source.key] // Granola, Fireflies e Fathom vêm pela conta, não por arquivo
  const resync = !!last && source.key !== 'whatsapp' && byPath && !!path // reimporta do mesmo lugar da última vez

  return (
    <div ref={card} className="ki-card" data-state={state} data-drag={dragging || undefined} style={{ ['--brand' as string]: source.brand }} {...dragProps}>
      {dragging && <div className="ki-dropping" aria-hidden><FileArrowDown size={22} weight="duotone" />solte pra atualizar o {source.label}</div>}
      <div ref={body} className="ki-card__body">
      <div className="ki-head">
        <span className="ki-logo"><img src={`/logos/${source.logo}`} alt="" /></span>
        <div className="min-w-0 flex-1">
          <div className="ki-name">{source.label}</div>
          <div className="ki-sub" suppressHydrationWarning>
            {last ? `sincronizado ${ago(last.at)}` : 'ainda não conectado'}
          </div>
        </div>
        <span className="ki-status"><span className="ki-dot" />{stateLabel}</span>
      </div>

      {method && (
        <div className="ki-guide">
          <div className="ki-guide__top">
            <span className="ki-guide__title">como importar</span>
            {methods.length > 1 && (
              <GlidePillTabs ariaLabel="Jeito de importar" value={method.id} onChange={setMethodId} options={methods.map((m) => ({ key: m.id, label: m.label }))} />
            )}
          </div>
          <ol className="ki-steps">
            {method.steps.map((st, i) => (
              <li key={i} className="ki-step"><span className="ki-step__n">{i + 1}</span><div className="ki-step__body">{st}</div></li>
            ))}
            <li className="ki-step ki-step--do">
              <span className="ki-step__n">{method.steps.length + 1}</span>
              <div className="ki-step__body">
                {method.finish === 'connect' ? (
                  <AccountAction source={source.key} conn={conn} onMsg={setMsg} />
                ) : method.finish === 'desktop' ? (
                  <button disabled={busy} onClick={() => run({ path: '' })} className="btn btn-primary gap-2">
                    <ArrowsClockwise size={14} weight="bold" className={busy ? 'animate-spin' : ''} />
                    {busy ? 'importando…' : last ? (method.again ?? 'sincronizar o WhatsApp Desktop') : (method.first ?? 'conectar WhatsApp Desktop')}
                  </button>
                ) : (
                  <button type="button" className="ki-drop" disabled={busy} onClick={() => fileInput.current?.click()}>
                    <FileArrowDown size={20} weight="duotone" />
                    <span><b>{busy ? 'importando…' : method.drop}</b><small>ou clique pra escolher o arquivo</small></span>
                  </button>
                )}
                {method.finish === 'drop' && <input ref={fileInput} type="file" multiple accept={method.accept} hidden onChange={onPick} />}
              </div>
            </li>
          </ol>
        </div>
      )}

      {msg && (msg.code === 'needs_disk_access' ? (
        <div className="ki-alert" role="alert">
          <WarningCircle size={18} weight="fill" />
          <div>
            <p>{msg.text}</p>
            <p className="ki-alert__how">Nos Ajustes, ligue o Kith na lista (se não aparecer, clique em + e escolha o Kith em Aplicativos). O Mac vai pedir pra reabrir o Kith: depois é só tentar de novo.</p>
            <a className="btn btn-primary" href={DISK_ACCESS} target="_blank" rel="noreferrer">abrir os Ajustes</a>
          </div>
        </div>
      ) : <p className="ki-msg" role="status">{msg.text}</p>)}

      {last && (
        <div ref={wrap} className="ki-summary-wrap">
        <button type="button" className="ki-summary" onClick={() => setDetails((d) => !d)} aria-expanded={details}>
          <span className="ki-summary__line">
            <b>{full(count)}</b> contatos
            {summary.map((k) => <span key={k}><i>·</i><b title={full(last.stats[k])}>{compact.format(last.stats[k])}</b> {STAT_LABEL[k] ?? k}</span>)}
          </span>
          <CaretDown size={14} weight="bold" className="ki-caret" />
        </button>
      {details && stats.length > 0 && (
        <dl className="ki-stats">
          {stats.map(([k, v]) => (
            <div key={k}><dt>{STAT_LABEL[k] ?? k.replace(/_/g, ' ')}</dt><dd>{full(v)}</dd></div>
          ))}
        </dl>
      )}
        </div>
      )}

      {config && (
        <div className="ki-config">
          <p>{source.hint}</p>
          <input value={path} onChange={(e) => setPath(e.target.value)} placeholder={source.placeholder} className="field w-full font-mono !text-label" />
          {source.key !== 'vcard' && (
            <input value={me} onChange={(e) => setMe(e.target.value)} placeholder={source.key === 'linkedin' ? 'URL do seu perfil (opcional, autodetecta)' : source.key === 'google' ? 'seu email (opcional, autodetecta)' : 'seu nome nas conversas (opcional)'} className="field w-full !text-label" />
          )}
          <button disabled={busy || (source.key !== 'whatsapp' && !path)} onClick={() => run({ path })} className="btn btn-primary gap-2 self-start">
            <ArrowsClockwise size={14} weight="bold" className={busy ? 'animate-spin' : ''} />{busy ? 'importando…' : 'importar desse caminho'}
          </button>
        </div>
      )}

      <div className="ki-actions">
        {resync && !config && (
          <button disabled={busy} onClick={() => run({ path })} className="btn gap-2" title={path}>
            <ArrowsClockwise size={14} weight="bold" className={busy ? 'animate-spin' : ''} />{busy ? 'importando…' : 'reimportar do mesmo lugar'}
          </button>
        )}
        {byPath && (
          <button type="button" onClick={() => setConfig((c) => !c)} className="ki-ghost" aria-expanded={config}>
            <GearSix size={14} weight="fill" /> {config ? 'fechar' : 'digitar o caminho'}
          </button>
        )}
        {last && last.errors.length > 0 && (
          <div ref={errWrap} className="ki-err">
            <button type="button" className="ki-err__pill" onClick={() => setErrOpen((o) => !o)} aria-expanded={errOpen}>
              <WarningCircle size={13} weight="fill" /> {last.errors.length} {last.errors.length === 1 ? 'erro' : 'erros'}
            </button>
            {errOpen && <ul className="ki-err__pop">{last.errors.map((e, i) => <li key={i}>{e.msg}</li>)}</ul>}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

/** Fontes conectadas por conta: o Granola entra pelo login no navegador; Fireflies e Fathom, pela chave de API. */
const ACCOUNT: Record<string, { base: string; label: string; mode: 'oauth' | 'key' }> = {
  granola: { base: '/api/granola', label: 'Granola', mode: 'oauth' },
  fireflies: { base: '/api/meetings/fireflies', label: 'Fireflies', mode: 'key' },
  fathom: { base: '/api/meetings/fathom', label: 'Fathom', mode: 'key' },
  outlook: { base: '/api/outlook', label: 'Outlook', mode: 'oauth' },
}

/** Último passo das fontes por conta: conectar (login ou chave) ou, já conectado, sincronizar e desconectar. */
function AccountAction({ source, conn, onMsg }: { source: string; conn?: Conn; onMsg: (text: string | null) => void }) {
  const router = useRouter()
  const acc = ACCOUNT[source]
  const [status, setStatus] = useState<Conn>(conn ?? { connected: false, email: null, syncedAt: null, error: null })
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'syncing'>('idle')
  const [key, setKey] = useState('')
  useEffect(() => { if (conn) setStatus(conn) }, [conn])

  async function sync() {
    setPhase('syncing'); onMsg(null)
    try {
      const r = await fetch(`${acc.base}/sync`, { method: 'POST' })
      if (!r.ok) onMsg(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `não deu pra sincronizar o ${acc.label}`)
    } finally {
      setPhase('idle')
      router.refresh()
    }
  }

  // login aberto no navegador: confere a cada 2 s até a conta aparecer (desiste depois de 10 min)
  useEffect(() => {
    if (phase !== 'waiting') return
    const started = Date.now()
    const t = setInterval(async () => {
      const s = (await fetch(acc.base).then((r) => r.json()).catch(() => null)) as Conn | null
      if (s?.connected) { clearInterval(t); setStatus(s); void sync() }
      else if (Date.now() - started > 10 * 60 * 1000) { clearInterval(t); setPhase('idle') }
    }, 2000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  async function connect() {
    onMsg(null)
    if (acc.mode === 'key') {
      setPhase('syncing')
      const r = await fetch(acc.base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) })
      const body = (await r.json().catch(() => null)) as (Conn & { error?: string }) | null
      if (!r.ok || !body?.connected) { setPhase('idle'); onMsg(body?.error ?? `não deu pra conectar o ${acc.label}`); return }
      setKey(''); setStatus(body); await sync()
      return
    }
    const r = await fetch(`${acc.base}/connect`, { method: 'POST' })
    const body = (await r.json().catch(() => null)) as { url?: string; error?: string } | null
    if (!body?.url) { onMsg(body?.error ?? `não deu pra abrir o login do ${acc.label}`); return }
    window.open(body.url, '_blank') // no app, abre no navegador padrão
    setPhase('waiting')
  }

  async function disconnect() {
    await fetch(acc.base, { method: 'DELETE' })
    setStatus({ connected: false, email: null, syncedAt: null, error: null })
    router.refresh()
  }

  if (!status.connected) return (
    <div className="ki-connect">
      {acc.mode === 'key' && (
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={`cole aqui a chave de API do ${acc.label}`}
          className="field w-full max-w-sm" autoComplete="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter' && key.trim()) void connect() }} />
      )}
      <button disabled={phase !== 'idle' || (acc.mode === 'key' && !key.trim())} onClick={connect} className="btn btn-primary gap-2">
        <LinkSimple size={14} weight="bold" />
        {phase === 'waiting' ? 'esperando o login no navegador…' : phase === 'syncing' ? 'trazendo as reuniões…' : `conectar o ${acc.label}`}
      </button>
      {phase === 'waiting' && <button type="button" className="ki-ghost" onClick={connect}>abrir o login de novo</button>}
      {status.error && phase === 'idle' && <p className="ki-connect__err"><WarningCircle size={13} weight="fill" />{status.error}</p>}
    </div>
  )
  return (
    <div className="ki-connect">
      <p className="ki-connect__who">conectado{status.email ? <> como <b>{status.email}</b></> : null}</p>
      <div className="ki-connect__row">
        <button disabled={phase !== 'idle'} onClick={sync} className="btn btn-primary gap-2">
          <ArrowsClockwise size={14} weight="bold" className={phase === 'syncing' ? 'animate-spin' : ''} />
          {phase === 'syncing' ? 'trazendo as reuniões…' : 'sincronizar agora'}
        </button>
        <button type="button" className="ki-ghost" onClick={disconnect} disabled={phase !== 'idle'}>desconectar</button>
      </div>
      {status.error && phase === 'idle' && <p className="ki-connect__err"><WarningCircle size={13} weight="fill" />{status.error}</p>}
    </div>
  )
}
