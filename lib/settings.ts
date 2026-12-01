import type { DB } from '../db'

// Configurações locais (tabela setting). A chave da API fica só no seu banco.

export const getSetting = (db: DB, key: string) =>
  (db.prepare(`SELECT value FROM setting WHERE key = ?`).pluck().get(key) as string | null | undefined) ?? null

export function setSetting(db: DB, key: string, value: string | null) {
  if (value == null || value === '') db.prepare(`DELETE FROM setting WHERE key = ?`).run(key)
  else db.prepare(`INSERT INTO setting(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value)
}

/** Chave salva no app; cai pro ANTHROPIC_API_KEY do ambiente. */
export const anthropicKey = (db: DB) => getSetting(db, 'anthropic_api_key') ?? process.env.ANTHROPIC_API_KEY ?? null

export const maskKey = (k: string | null) => (k ? `${k.slice(0, 10)}…${k.slice(-4)}` : null)

/** Servidor do Kith (assinatura e IA do Kith). KITH_API_URL troca pra testar outro deploy. */
export const KITH_API = (process.env.KITH_API_URL || 'https://kithapp.co').replace(/\/$/, '')

/** Licença do plano pago (Pro/Max), que chega pelo link kith://activate ou colada em Configurações. */
export const kithLicense = (db: DB) => getSetting(db, 'kith_license')

export const isLicense = (s: string) => /^k1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s)
