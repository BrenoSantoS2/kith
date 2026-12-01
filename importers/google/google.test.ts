import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../../db'
import { runImport } from '..'
import { icsDate, parseIcs } from './ics'
import { decodeHeader, parseAddresses } from './mbox'

const FX = path.join(__dirname, '..', '..', 'fixtures', 'google')
let db: DB
let dataDir: string
const one = (sql: string, ...a: unknown[]) => db.prepare(sql).get(...a) as any
const all = (sql: string, ...a: unknown[]) => db.prepare(sql).all(...a) as any[]

beforeEach(() => {
  db = openDb(':memory:')
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-g-'))
})

describe('parsers', () => {
  it('ics: fuso, dia inteiro, CN com vírgula, linha dobrada', () => {
    expect(icsDate('20240215T090000', { TZID: 'America/Sao_Paulo' })).toBe('2024-02-15T12:00:00.000Z')
    expect(icsDate('20240110T150000Z', {})).toBe('2024-01-10T15:00:00.000Z')
    expect(icsDate('20240110', {})).toBe('2024-01-10T12:00:00.000Z')
    const cal = parseIcs(fs.readFileSync(path.join(FX, 'Takeout/Calendar/eu@exemplo.com.ics'), 'utf8'))
    expect(cal.name).toBe('eu@exemplo.com')
    expect(cal.events[0].attendees[0]).toEqual({ email: 'ana@nubank.com.br', name: 'Ana Ribeiro', partstat: 'ACCEPTED' })
    expect(cal.events[1].organizer?.name).toBe('Silva, Carla')
  })
  it('mbox: endereços e encoded-words', () => {
    expect(parseAddresses('"Silva, Ana" <Ana@X.com>, b@y.com')).toEqual([{ email: 'ana@x.com', name: 'Silva, Ana' }, { email: 'b@y.com', name: null }])
    expect(decodeHeader('=?UTF-8?B?Q2FybGEgU2lsdmEgw4lsZGVy?=')).toBe('Carla Silva Élder')
    expect(decodeHeader('=?ISO-8859-1?Q?Jo=E3o?=')).toBe('João')
  })
  it('import limpa remetente automático que um import antigo deixou passar', () => {
    db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'x@bf07x.hubspotemail.net', 'x', '{"origin":"gmail"}'), ('google', 'suporte@loja.com', 's', '{"origin":"gmail"}'), ('google', 'suporte@amiga.com', 'Amiga', '{"origin":"contacts"}')`).run()
    const r = runImport(db, 'google', path.join(FX, 'Takeout'), { dataDir })
    expect(r.stats.removed_automated).toBe(2)
    expect(db.prepare(`SELECT count(*) FROM contact WHERE source_id = 'suporte@amiga.com'`).pluck().get()).toBe(1) // da agenda: fica
  })
})

describe('importGoogle', () => {
  it('contatos + agenda + gmail viram uma pessoa por email, sem conteúdo', () => {
    const r = runImport(db, 'google', path.join(FX, 'Takeout'), { dataDir })
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ contacts_cards: 2, meetings: 2, meetings_too_big: 1, meetings_declined: 1, emails_sent: 2, emails_received: 1, emails_bulk: 2, emails_mass: 1 })
    // Ana: agenda do Google + reunião + email (dois emails dela) = um contato só
    const ana = all(`SELECT id FROM contact WHERE display_name = 'Ana Ribeiro'`)
    expect(ana).toHaveLength(1)
    const anaStats = one(`SELECT msg_total, msg_out, tier FROM contact_stats WHERE contact_id = ?`, ana[0].id)
    expect(anaStats).toMatchObject({ msg_total: 3, msg_out: 3, tier: 'proximo' })
    // Carla: só veio da agenda/gmail, nome do convite; reunião aceita = out, email dela = in
    const carla = one(`SELECT c.id, c.display_name, s.msg_out, s.msg_in FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE c.source_id = 'carla@btgpactual.com'`)
    expect(carla).toMatchObject({ display_name: 'Silva, Carla', msg_out: 1, msg_in: 1 })
    // ninguém da sala de reunião, do spam, da newsletter, do disparo ou você mesmo
    const ids = all(`SELECT source_id FROM contact`).map((x) => x.source_id)
    expect(ids.some((s: string) => /resource\.calendar|spam\.com|loja\.com|no-reply|pessoa\d|eu@exemplo/.test(s))).toBe(false)
    // nada de assunto/corpo no banco
    const dump = JSON.stringify(all(`SELECT * FROM thread`)) + JSON.stringify(all(`SELECT * FROM contact`))
    expect(dump).not.toMatch(/assunto|corpo|secreto|lembrete/)
  })

  it('arquivo de agendamento não vira um segundo email seu', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-gcal-'))
    fs.mkdirSync(path.join(dir, 'Calendar'))
    for (const f of ['eu@exemplo.com.ics', 'eu@exemplo.com.appointment_schedule.ics']) fs.copyFileSync(path.join(FX, 'Takeout/Calendar/eu@exemplo.com.ics'), path.join(dir, 'Calendar', f))
    expect(runImport(db, 'google', dir, { dataDir }).stats.me_emails).toBe(1)
  })

  it('reimportar não duplica', () => {
    runImport(db, 'google', path.join(FX, 'Takeout'), { dataDir })
    const n = () => [one(`SELECT count(*) n FROM contact`).n, one(`SELECT count(*) n FROM interaction`).n]
    const first = n()
    runImport(db, 'google', path.join(FX, 'Takeout'), { dataDir })
    expect(n()).toEqual(first)
  })

  it('email corporativo põe a pessoa na empresa', () => {
    db.prepare(`INSERT INTO contact(source, source_id, display_name, company, position, connected_on) VALUES ('linkedin', 'u1', 'Alguém BTG', 'BTG Pactual', 'Analyst', '2024-01-01')`).run()
    runImport(db, 'google', path.join(FX, 'Takeout'), { dataDir })
    const carla = one(`SELECT s.company, s.sector FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE c.source_id = 'carla@btgpactual.com'`)
    expect(carla).toMatchObject({ company: 'BTG Pactual', sector: 'financas' })
    expect(one(`SELECT people FROM company WHERE key = 'btg pactual'`).people).toBe(2)
  })
})
