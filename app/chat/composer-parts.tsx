'use client'
// Peças do campo de mensagem. Os ícones que mudam de estado se transformam um no outro (morphicons),
// com os dados do pacote lucide (não os componentes do lucide-react).
import { ArrowDown, ArrowUp, Plus, Telescope, Zap } from 'lucide'
import { FileText, Sheet, X } from 'lucide-react'
import { MorphIcon } from 'morphicons/react'
import { useState } from 'react'
import type { UiFile } from '@/lib/chat/attachments'
import { useDevice } from '../shell/platform'
import { sizeLabel, type Pending } from './attach'

/** Parar: quadrado cheio desenhado com traço (três quadrados encaixados), pra a seta virar ele no morph. */
const STOP = 'M8 8h8v8H8zM10 10h4v4h-4zM11 11h2v2h-2z'

/** Rápido ↔ a fundo. Um botão só: o ícone vira o outro e o rótulo troca; a fundo acende o céu de anoitecer. */
export function ModeToggle({ deep, disabled, onToggle }: { deep: boolean; disabled?: boolean; onToggle: () => void }) {
  const device = useDevice()
  return (
    <button type="button" className="kc-mode" aria-pressed={deep} disabled={disabled} onClick={onToggle}
      title={deep ? 'A fundo: pesquisa na web e rotas de segundo grau. Clique pra voltar ao rápido.' : `Rápido: responde com o que está no seu ${device}. Clique pra investigar a fundo.`}>
      <span className="kc-mode__sky" aria-hidden />
      <MorphIcon icon={deep ? Telescope : Zap} size={15} strokeWidth={2} spring="snappy" className="kc-mode__icon" />
      <span className="kc-mode__label">
        <span data-show={!deep || undefined}>Rápido</span>
        <span data-show={deep || undefined} aria-hidden={!deep}>A fundo</span>
      </span>
    </button>
  )
}

export function SendButton({ busy, disabled, deep, onStop }: { busy: boolean; disabled: boolean; deep: boolean; onStop: () => void }) {
  return (
    <button type={busy ? 'button' : 'submit'} className="kc-send" data-deep={deep || undefined} disabled={!busy && disabled}
      onClick={busy ? onStop : undefined} aria-label={busy ? 'Parar' : deep ? 'Investigar a fundo' : 'Enviar'}>
      <MorphIcon icon={busy ? STOP : ArrowUp} size={18} strokeWidth={2.25} spring="snappy" />
    </button>
  )
}

/** Anexar: o + vira uma seta pra baixo enquanto tem arquivo sendo arrastado por cima. */
export function AttachButton({ dragging, disabled, onPick }: { dragging: boolean; disabled?: boolean; onPick: () => void }) {
  return (
    <button type="button" className="kc-attach" data-drag={dragging || undefined} disabled={disabled} onClick={onPick}
      aria-label="Anexar arquivo" title="Anexar imagem, PDF, CSV ou texto (ou arraste pra cá)">
      <MorphIcon icon={dragging ? ArrowDown : Plus} size={17} strokeWidth={2} spring="snappy" />
    </button>
  )
}

const docIcon = (name: string) => (/\.(csv|tsv)$/i.test(name) ? Sheet : FileText)
const docType = (f: { name: string; kind: string }) => (f.kind === 'pdf' ? 'PDF' : (/\.([a-z0-9]{1,5})$/i.exec(f.name)?.[1] ?? 'texto').toUpperCase())

/** Anexo no campo, antes de enviar. */
export function FileChip({ file, onRemove }: { file: Pending; onRemove: () => void }) {
  const Icon = docIcon(file.name)
  return (
    <div className="kc-file" data-kind={file.kind} title={file.name}>
      {file.kind === 'image'
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={file.preview} alt={file.name} className="kc-file__img" />
        : <>
          <span className="kc-file__icon"><Icon size={17} /></span>
          <span className="kc-file__text">
            <span className="kc-file__name">{file.name}</span>
            <span className="kc-file__meta">{docType(file)} · {sizeLabel(file.bytes)}</span>
          </span>
        </>}
      <button type="button" className="kc-file__x" onClick={onRemove} aria-label={`Tirar ${file.name}`}><X size={11} strokeWidth={2.5} /></button>
    </div>
  )
}

/** Anexos de uma pergunta já enviada, em cima da bolha. */
export function SentFiles({ files }: { files: UiFile[] }) {
  return (
    <div className="kc-sent-files">
      {files.map((f, i) => {
        if (f.kind === 'image' && f.src) {
          // eslint-disable-next-line @next/next/no-img-element
          return <img key={i} src={f.src} alt={f.name} className="kc-sent-files__img" loading="lazy" />
        }
        const Icon = docIcon(f.name)
        return (
          <div key={i} className="kc-file kc-file--sent" data-kind={f.kind} title={f.name}>
            <span className="kc-file__icon"><Icon size={17} /></span>
            <span className="kc-file__text">
              <span className="kc-file__name">{f.name}</span>
              <span className="kc-file__meta">{docType(f)}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Cobre a conversa enquanto arrasta arquivos por cima. */
export function DropOverlay({ show }: { show: boolean }) {
  return (
    <div className="kc-drop" data-show={show || undefined} aria-hidden>
      <div className="kc-drop__box">
        <span className="kc-drop__icon"><MorphIcon icon={show ? ArrowDown : Plus} size={22} strokeWidth={2} spring="bouncy" /></span>
        <b>Solte pra anexar à pergunta</b>
        <span>Imagem, PDF, CSV ou texto · até uns 2 MB</span>
      </div>
    </div>
  )
}

/** Quantas investigações a fundo sobram no mês ("sobram 18 de 20"); null quando não há cota (chave própria). */
export type DeepLeft = { used: number; quota: number } | null

export function deepLeftText(d: DeepLeft): string | null {
  if (!d) return null
  const left = Math.max(0, d.quota - d.used)
  if (!left) return d.quota === 1 ? 'você já usou a deste mês' : `você já usou as ${d.quota} deste mês`
  return `${left === 1 ? 'sobra' : 'sobram'} ${left} de ${d.quota} este mês`
}

/** Dica ao lado do botão de modo, só com "a fundo" ligado: o que ele faz e quantas investigações sobram. */
export function DeepHint({ show, left }: { show: boolean; left: DeepLeft }) {
  const count = deepLeftText(left)
  const empty = !!left && left.used >= left.quota
  return (
    <span className="kc-bar__hint" data-show={show || undefined}>
      pesquisa na web e rotas de 2º grau
      {count && <span className="kc-bar__left" data-empty={empty || undefined}>{count}</span>}
    </span>
  )
}

/** Depois de uma resposta rápida: a mesma pergunta, a fundo. No hover o raio vira a luneta. */
export function DeeperButton({ onClick, left }: { onClick: () => void; left?: DeepLeft }) {
  const [hot, setHot] = useState(false)
  return (
    <button type="button" className="kc-deeper" onClick={onClick}
      onMouseEnter={() => setHot(true)} onMouseLeave={() => setHot(false)} onFocus={() => setHot(true)} onBlur={() => setHot(false)}>
      <span className="kc-deeper__icon"><span className="kc-mode__sky" aria-hidden /><MorphIcon icon={hot ? Telescope : Zap} size={14} strokeWidth={2} spring="snappy" /></span>
      <span className="kc-deeper__text">
        <b>Investigar a fundo</b>
        <span>pesquisa na web e rotas de segundo grau{deepLeftText(left ?? null) ? ` · ${deepLeftText(left ?? null)}` : ''}</span>
      </span>
    </button>
  )
}
