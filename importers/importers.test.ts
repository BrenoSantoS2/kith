import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../db'
import { buildChatStorage } from '../fixtures/whatsapp/build'
import { runImport } from '.'

const FX = path.join(__dirname, '..', 'fixtures')
let db: DB
let dataDir: string
const count = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-test-'))
  db = openDb(':memory:')
})

describe('vcard', () => {
  it('importa fixture com contagens exatas', () => {
    const r = runImport(db, 'vcard', path.join(FX, 'vcard/contacts.vcf'), { dataDir })
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ cards: 4, contacts: 4, photos: 1 })
    expect(count(`SELECT count(*) n FROM contact_phone`)).toBe(4)
    const maria = db.prepare(`SELECT * FROM contact WHERE source_id = 'uid-maria'`).get() as any
    expect(maria.display_name).toBe('Maria Conceição da Silva Araújo')
    expect(maria.last_name).toBe('Conceição')
    const joao = db.prepare(`SELECT * FROM contact WHERE source_id = 'uid-joao'`).get() as any
    expect(joao).toMatchObject({ company: 'Acme Ltda - Vendas', position: 'Diretor' })
    expect(JSON.parse(joao.extra_json)).toMatchObject({ bday: '1990-05-01', note: 'Conheci no evento, legal' })
    expect(fs.existsSync(JSON.parse(joao.extra_json).photo)).toBe(true)
    expect(count(`SELECT count(*) n FROM contact_email WHERE email = 'joao@acme.com'`)).toBe(1)
    expect(count(`SELECT count(*) n FROM contact WHERE source_id = 'uid-pedro'`)).toBe(1)
  })
})

describe('linkedin', () => {
  it('primeiro arquivo do export (só perfil): explica que as conexões vêm no completo', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-li-basic-'))
    fs.writeFileSync(path.join(dir, 'Profile.csv'), 'First Name,Last Name,Headline\nAna,Teste,Fundadora\n')
    fs.writeFileSync(path.join(dir, 'Registration.csv'), 'Registered At\n1/1/20\n')
    const r = runImport(db, 'linkedin', dir, { dataDir })
    expect(r.status).toBe('failed')
    expect(r.errors[0].msg).toMatch(/primeiro arquivo do LinkedIn.*Complete_LinkedInDataExport/)
    expect(count(`SELECT count(*) n FROM contact`)).toBe(0)
  })

  it('pula notas, importa conexões e mensagens', () => {
    const r = runImport(db, 'linkedin', path.join(FX, 'linkedin'), { dataDir })
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ connections: 3, messages: 4, threads: 2 })
    expect(count(`SELECT count(*) n FROM contact WHERE source = 'linkedin'`)).toBe(4) // 3 conexões + recrutador
    expect(count(`SELECT count(*) n FROM contact WHERE source_id LIKE '%eu-mesmo%'`)).toBe(0)
    const bruno = db.prepare(`SELECT * FROM contact WHERE first_name = 'Bruno'`).get() as any
    expect(bruno).toMatchObject({ source_id: 'https://www.linkedin.com/in/brunocosta', company: 'Itaú, S.A.', connected_on: '2020-01-02T00:00:00.000Z' })
    const ana = db.prepare(`SELECT s.* FROM contact_stats s JOIN contact c ON c.id = s.contact_id WHERE c.first_name = 'Ana'`).get() as any
    expect(ana).toMatchObject({ msg_total: 2, msg_out: 1, msg_in: 1, last_interaction: '2023-05-01T12:05:00.000Z' })
  })
})

describe('whatsapp', () => {
  it('ChatStorage: 1:1, grupos, @lid, datas', () => {
    const file = path.join(dataDir, 'ChatStorage.sqlite')
    buildChatStorage(file)
    const before = fs.readFileSync(file)
    const r = runImport(db, 'whatsapp', file, { dataDir })
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ chats_1to1: 2, groups: 1, skipped_sessions: 1, messages_1to1: 4, group_messages: 4, skipped_system_messages: 2, address_book: 1, photos: 1 })
    const joaoPhoto = db.prepare(`SELECT json_extract(extra_json, '$.photo') FROM contact WHERE source_id = '5511987654321@s.whatsapp.net'`).pluck().get() as string
    expect(fs.readFileSync(joaoPhoto)).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))
    expect(joaoPhoto.startsWith(path.join(dataDir, 'photos'))).toBe(true)
    expect(db.prepare(`SELECT json_extract(extra_json, '$.photo') FROM contact WHERE source_id = '5511911112222@s.whatsapp.net'`).pluck().get()).toBeNull()
    expect(fs.readFileSync(file).equals(before)).toBe(true)
    expect(count(`SELECT count(*) n FROM contact WHERE source = 'whatsapp'`)).toBe(5)
    const lid = db.prepare(`SELECT * FROM contact WHERE source_id = '99999999999999@lid'`).get() as any
    expect(lid.display_name).toBe('Primo Oculto')
    expect(count(`SELECT count(*) n FROM contact_phone WHERE contact_id = ?`, lid.id)).toBe(0)
    expect(db.prepare(`SELECT display_name FROM contact WHERE source_id = '5511911112222@s.whatsapp.net'`).pluck().get()).toBe('Tia Push')
    const joao = db.prepare(`SELECT s.* FROM contact_stats s JOIN contact c ON c.id = s.contact_id WHERE c.source_id = '5511987654321@s.whatsapp.net'`).get() as any
    expect(joao).toMatchObject({ msg_total: 3, msg_out: 2, msg_in: 1, group_count: 1, first_interaction: '2024-01-10T12:00:00.000Z', last_interaction: '2024-03-05T08:30:00.000Z' })
    expect(db.prepare(`SELECT member_count FROM thread WHERE is_group = 1`).pluck().get()).toBe(4)
    // @lid resolvido pela agenda vira o JID de telefone, com nome e telefone
    const tio = db.prepare(`SELECT * FROM contact WHERE source_id = '5511955554444@s.whatsapp.net'`).get() as any
    expect(tio.display_name).toBe('Tio Agenda')
    expect(JSON.parse(tio.extra_json)).toMatchObject({ lid: '88888888888888@lid', saved_name: 'Tio Agenda' })
    expect(count(`SELECT count(*) n FROM contact WHERE source_id = '88888888888888@lid'`)).toBe(0)
    expect(count(`SELECT count(*) n FROM interaction WHERE contact_id = ?`, tio.id)).toBe(1)
    // JID antigo sem 9 cruza com a agenda pela match_key
    expect(db.prepare(`SELECT match_key FROM contact_phone p JOIN contact c ON c.id = p.contact_id WHERE c.source_id = '552187654321@s.whatsapp.net'`).pluck().get()).toBe('+552187654321')
  })

  it('import antigo sem agenda + import novo com agenda: funde sem duplicar nem perder mensagem', () => {
    const file = path.join(dataDir, 'ChatStorage.sqlite')
    buildChatStorage(file, { withAddressBook: false })
    runImport(db, 'whatsapp', file, { dataDir })
    const lid = db.prepare(`SELECT id FROM contact WHERE source_id = '88888888888888@lid'`).pluck().get() as number
    expect(count(`SELECT count(*) n FROM interaction WHERE contact_id = ?`, lid)).toBe(1)
    const total = count(`SELECT count(*) n FROM interaction`)
    buildChatStorage(file)
    runImport(db, 'whatsapp', file, { dataDir })
    expect(count(`SELECT count(*) n FROM contact WHERE source_id = '88888888888888@lid'`)).toBe(0)
    expect(count(`SELECT count(*) n FROM interaction`)).toBe(total)
    const tio = db.prepare(`SELECT id FROM contact WHERE source_id = '5511955554444@s.whatsapp.net'`).pluck().get() as number
    expect(count(`SELECT count(*) n FROM interaction WHERE contact_id = ?`, tio)).toBe(1)
    expect(count(`SELECT count(*) n FROM thread_member WHERE contact_id = ?`, tio)).toBe(1)
  })

  it('fallback _chat.txt', () => {
    const r = runImport(db, 'whatsapp', path.join(FX, 'whatsapp/_chat.txt'), { dataDir, me: 'Eu' })
    expect(r.stats).toMatchObject({ txt_messages: 3 })
    const s = db.prepare(`SELECT s.* FROM contact_stats s JOIN contact c ON c.id = s.contact_id WHERE c.display_name = 'Fulano de Tal'`).get() as any
    expect(s).toMatchObject({ msg_total: 3, msg_out: 1, msg_in: 2 })
  })
})

describe('instagram', () => {
  it('seguidores, seguindo, mútuos, DMs e encoding', () => {
    const r = runImport(db, 'instagram', path.join(FX, 'instagram'), { dataDir })
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ followers: 2, following: 2, mutual: 1, dm_threads: 2, dm_messages: 4 })
    const joao = db.prepare(`SELECT * FROM contact WHERE source_id = 'joaosilva'`).get() as any
    expect(JSON.parse(joao.extra_json)).toMatchObject({ follows_me: true, i_follow: true, mutual: true })
    const cel = db.prepare(`SELECT extra_json FROM contact WHERE source_id = 'celebridade'`).pluck().get() as string
    expect(JSON.parse(cel)).toMatchObject({ follows_me: false, i_follow: true, mutual: false })
    // DM 1:1 ligada pelo nome da pasta (joaosilva_123)
    expect(count(`SELECT count(*) n FROM interaction WHERE contact_id = ?`, joao.id)).toBe(2)
    expect(db.prepare(`SELECT display_name FROM contact WHERE source_id LIKE 'dm:%'`).pluck().all()).toEqual(['Zé Ninguém'])
    expect(db.prepare(`SELECT title FROM thread WHERE is_group = 1`).pluck().get()).toBe('Grupo da Família')
    expect(count(`SELECT count(*) n FROM contact WHERE display_name LIKE '%Ã%'`)).toBe(0)
  })
})

describe('idempotência', () => {
  it('importar duas vezes não duplica nada', () => {
    const file = path.join(dataDir, 'ChatStorage.sqlite')
    buildChatStorage(file)
    const all = () => {
      runImport(db, 'vcard', path.join(FX, 'vcard'), { dataDir })
      runImport(db, 'linkedin', path.join(FX, 'linkedin'), { dataDir })
      runImport(db, 'whatsapp', file, { dataDir })
      runImport(db, 'instagram', path.join(FX, 'instagram'), { dataDir })
    }
    const snap = () => ['contact', 'contact_phone', 'contact_email', 'thread', 'thread_member', 'interaction'].map((t) => count(`SELECT count(*) n FROM ${t}`))
    all()
    const first = snap()
    all()
    expect(snap()).toEqual(first)
  })

  it('erro fatal numa fonte não derruba as outras', () => {
    runImport(db, 'vcard', path.join(FX, 'vcard'), { dataDir })
    const r = runImport(db, 'linkedin', path.join(FX, 'nao-existe'), { dataDir })
    expect(r.status).toBe('failed')
    expect(count(`SELECT count(*) n FROM contact`)).toBe(4)
  })
})

describe('linkedin: url com %xx', () => {
  it('conexão (%c3%a3) e mensagem (ã) viram o mesmo contato, e import antigo migra', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-li-'))
    fs.writeFileSync(path.join(dir, 'Connections.csv'), 'Notes:\n"x"\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\nJoão,Cava,https://www.linkedin.com/in/jo%C3%A3o-cava,,Paperbite,CEO,01 Jan 2024\n')
    fs.writeFileSync(path.join(dir, 'messages.csv'), [
      'CONVERSATION ID,CONVERSATION TITLE,FROM,SENDER PROFILE URL,TO,RECIPIENT PROFILE URLS,DATE,SUBJECT,CONTENT,FOLDER',
      'c1,,João Cava,https://www.linkedin.com/in/joão-cava,Eu,https://www.linkedin.com/in/eu,2024-02-01 10:00:00 UTC,,oi,INBOX',
      'c2,,Eu,https://www.linkedin.com/in/eu,Joana Slug Novo,https://www.linkedin.com/in/joana-novo,2024-02-02 10:00:00 UTC,,oi,INBOX',
      'c2,,Joana Slug Novo,https://www.linkedin.com/in/joana-novo,Eu,https://www.linkedin.com/in/eu,2024-02-03 10:00:00 UTC,,oi,INBOX',
    ].join('\n'))
    // simula um import antigo que guardou a URL codificada, com uma decisão em cima dela
    db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('linkedin', 'https://www.linkedin.com/in/jo%c3%a3o-cava', 'João Cava')`).run()
    db.prepare(`INSERT INTO match_decision VALUES ('linkedin:https://www.linkedin.com/in/jo%c3%a3o-cava', 'whatsapp:1@s.whatsapp.net', 'different', 'x')`).run()
    const r = runImport(db, 'linkedin', dir, { dataDir, me: 'https://www.linkedin.com/in/eu' })
    expect(r.stats.migrated_urls).toBe(1)
    const joao = db.prepare(`SELECT id, source_id FROM contact WHERE display_name = 'João Cava'`).all() as any[]
    expect(joao).toHaveLength(1)
    expect(joao[0].source_id).toBe('https://www.linkedin.com/in/joão-cava')
    expect(count(`SELECT count(*) n FROM interaction WHERE contact_id = ?`, joao[0].id)).toBe(1)
    expect(db.prepare(`SELECT a_key FROM match_decision`).pluck().get()).toBe('linkedin:https://www.linkedin.com/in/joão-cava')
  })
})

describe('linkedin: reimport', () => {
  it('não migra (nem recria) nada quando as URLs já estão decodificadas', () => {
    runImport(db, 'linkedin', path.join(FX, 'linkedin'), { dataDir })
    const ids = db.prepare(`SELECT id FROM contact WHERE source = 'linkedin' ORDER BY id`).pluck().all()
    const r = runImport(db, 'linkedin', path.join(FX, 'linkedin'), { dataDir })
    expect(r.stats.migrated_urls).toBeUndefined()
    expect(db.prepare(`SELECT id FROM contact WHERE source = 'linkedin' ORDER BY id`).pluck().all()).toEqual(ids)
  })
})
