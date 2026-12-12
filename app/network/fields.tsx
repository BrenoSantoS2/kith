'use client'
import { useState } from 'react'
import { addValue, linkLabel, safeHttpUrl, sameText, toggleValue } from './format'

export function ExternalLink({ href }: { href: string }) {
  const safe = safeHttpUrl(href)
  if (!safe) return <span className="net-raw">{href}</span>
  return (
    <a className="net-ext" href={safe} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {linkLabel(safe)}
    </a>
  )
}

export function MultiField({ label, suggestions, values, onChange }: {
  label: string
  suggestions: readonly string[]
  values: string[]
  onChange: (values: string[]) => void
}) {
  const [custom, setCustom] = useState('')
  const extras = values.filter((value) => !suggestions.some((item) => sameText(item, value)))

  function addCustom() {
    onChange(addValue(values, custom))
    setCustom('')
  }

  return (
    <div className="net-field" role="group" aria-label={label}>
      <span className="net-label">{label} <span className="net-opt">vários, opcional</span></span>
      <div className="net-chips">
        {suggestions.map((item) => {
          const pressed = values.some((value) => sameText(value, item))
          return (
            <button key={item} type="button" className="net-chip" aria-pressed={pressed} onClick={() => onChange(toggleValue(values, item))}>
              {item}
            </button>
          )
        })}
        {extras.map((item) => (
          <button key={item} type="button" className="net-chip" aria-label={`Remover ${item}`} onClick={() => onChange(toggleValue(values, item))}>
            {item} <span aria-hidden="true">×</span>
          </button>
        ))}
      </div>
      <div className="net-add">
        <input
          className="field net-input"
          value={custom}
          placeholder="Adicionar outro"
          aria-label={`Adicionar ${label.toLocaleLowerCase('pt-BR')}`}
          autoComplete="off"
          onChange={(event) => setCustom(event.target.value)}
          // texto digitado e não confirmado também vale: sem isso, clicar em "Cadastrar" descartava o grupo novo em silêncio
          onBlur={() => { if (custom.trim()) addCustom() }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            addCustom()
          }}
        />
        <button type="button" className="btn" onClick={addCustom} disabled={!custom.trim()}>Adicionar</button>
      </div>
    </div>
  )
}

export function DimensionField({ label, suggestions, value, onChange }: {
  label: string
  suggestions: readonly string[]
  value: string
  onChange: (value: string) => void
}) {
  const known = suggestions.some((item) => sameText(item, value))
  return (
    <div className="net-field" role="group" aria-label={label}>
      <span className="net-label">{label} <span className="net-opt">opcional</span></span>
      <div className="net-chips">
        {suggestions.map((item) => {
          const pressed = sameText(value, item)
          return (
            <button key={item} type="button" className="net-chip" aria-pressed={pressed} onClick={() => onChange(pressed ? '' : item)}>
              {item}
            </button>
          )
        })}
      </div>
      <input
        className="field net-input"
        value={known ? '' : value}
        placeholder="Ou escreva outro"
        aria-label={`${label}, outro`}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}
