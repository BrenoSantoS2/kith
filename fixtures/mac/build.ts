import Database from 'better-sqlite3'
import fs from 'node:fs'

// Bancos falsos no formato dos apps do Mac (só as colunas que o Kith lê), pra testar os importadores sem dado real.

const APPLE = 978307200
const sec = (iso: string) => Date.parse(iso) / 1000 - APPLE
const nano = (iso: string) => sec(iso) * 1e9

const fresh = (file: string) => {
  for (const suf of ['', '-wal', '-shm']) fs.rmSync(file + suf, { force: true })
  return new Database(file)
}

/** Texto no formato do attributedBody (typedstream), como o Mensagens guarda nas versões novas. */
export function attributed(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf8')
  const len = bytes.length < 0x80 ? Buffer.from([bytes.length]) : Buffer.concat([Buffer.from([0x81]), Buffer.from([bytes.length & 0xff, bytes.length >> 8])])
  return Buffer.concat([Buffer.from('\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85\x92\x84\x84\x84\x08NSString\x01\x94\x84\x01+', 'latin1'), len, bytes, Buffer.from('\x86\x84\x02iI', 'latin1')])
}

/** chat.db do Mensagens: João (privado, por telefone), Ana (privado, por email) e o grupo "Viagem". */
export function buildChatDb(file: string) {
  const db = fresh(file)
  db.exec(`
    CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT, service TEXT);
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, guid TEXT, style INTEGER, chat_identifier TEXT, display_name TEXT);
    CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY, guid TEXT, text TEXT, attributedBody BLOB, handle_id INTEGER, date INTEGER, is_from_me INTEGER, associated_message_type INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, service TEXT);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER, message_date INTEGER);
  `)
  const h = db.prepare(`INSERT INTO handle VALUES (?, ?, ?)`)
  h.run(1, '+5511987654321', 'iMessage')
  h.run(2, 'Ana@Exemplo.com', 'iMessage')
  h.run(3, '+5521999990000', 'SMS')
  h.run(4, '28282', 'SMS') // código curto: não é pessoa
  const c = db.prepare(`INSERT INTO chat VALUES (?, ?, ?, ?, ?)`)
  c.run(1, 'iMessage;-;+5511987654321', 45, '+5511987654321', '')
  c.run(2, 'iMessage;-;ana@exemplo.com', 45, 'ana@exemplo.com', '')
  c.run(3, 'iMessage;+;chat123', 43, 'chat123', 'Viagem')
  c.run(4, 'SMS;-;28282', 45, '28282', '')
  for (const [chat, handle] of [[1, 1], [2, 2], [3, 1], [3, 3], [4, 4]]) db.prepare(`INSERT INTO chat_handle_join VALUES (?, ?)`).run(chat, handle)
  const m = db.prepare(`INSERT INTO message (ROWID, guid, text, attributedBody, handle_id, date, is_from_me, associated_message_type, item_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const j = db.prepare(`INSERT INTO chat_message_join VALUES (?, ?, 0)`)
  const add = (id: number, chat: number, text: string | null, body: Buffer | null, handle: number, iso: string, me: number, amt = 0, item = 0) => { m.run(id, `G${id}`, text, body, handle, nano(iso), me, amt, item); j.run(chat, id) }
  add(1, 1, 'Oi João, tudo bem?', null, 1, '2026-11-01T12:00:00Z', 1)
  add(2, 1, null, attributed('Tudo ótimo! Bora almoçar sexta?'), 1, '2026-11-01T12:05:00Z', 0)
  add(3, 1, null, null, 1, '2026-11-01T12:06:00Z', 0, 2000) // reação
  add(4, 2, 'Ana, mandei o contrato', null, 2, '2026-11-02T09:00:00Z', 1)
  add(5, 3, 'Passagens compradas', null, 3, '2026-11-03T20:00:00Z', 0)
  add(6, 3, 'Fechou!', null, 0, '2026-11-03T20:01:00Z', 1)
  add(7, 3, null, null, 0, '2026-11-03T20:02:00Z', 0, 0, 2) // mudou o nome do grupo
  add(8, 4, 'Seu código é 1234', null, 4, '2026-11-04T08:00:00Z', 0)
  add(9, 1, '￼', null, 1, '2026-11-05T10:00:00Z', 0) // foto sem legenda
  db.close()
}

/** CallHistory.storedata: duas ligações com o João (uma atendida), uma perdida da Bia e um FaceTime por email. */
export function buildCallHistory(file: string) {
  const db = fresh(file)
  db.exec(`CREATE TABLE ZCALLRECORD (Z_PK INTEGER PRIMARY KEY, ZADDRESS BLOB, ZDATE TIMESTAMP, ZDURATION FLOAT, ZORIGINATED INTEGER, ZANSWERED INTEGER, ZNAME VARCHAR, ZUNIQUE_ID VARCHAR, ZSERVICE_PROVIDER VARCHAR)`)
  const r = db.prepare(`INSERT INTO ZCALLRECORD VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  r.run(1, '+55 11 98765-4321', sec('2026-11-10T15:00:00Z'), 312.4, 1, 1, 'João Silva', 'U1', 'com.apple.Telephony')
  r.run(2, Buffer.from('+5511987654321'), sec('2026-11-11T15:00:00Z'), 0, 0, 0, 'João Silva', 'U2', 'com.apple.Telephony')
  r.run(3, '+5531988887777', sec('2026-11-12T18:00:00Z'), 0, 0, 0, null, 'U3', 'com.apple.Telephony')
  r.run(4, 'ana@exemplo.com', sec('2026-11-13T21:00:00Z'), 95, 0, 1, 'Ana', 'U4', 'com.apple.FaceTime')
  r.run(5, 'Desconhecido', sec('2026-11-14T10:00:00Z'), 0, 0, 0, null, 'U5', 'com.apple.Telephony')
  db.close()
}

/** Envelope Index do Mail (V10): Gmail com etiquetas, um enviado seu, uma newsletter e um spam. */
export function buildEnvelopeIndex(file: string) {
  const db = fresh(file)
  db.exec(`
    CREATE TABLE addresses (ROWID INTEGER PRIMARY KEY, address TEXT, comment TEXT);
    CREATE TABLE mailboxes (ROWID INTEGER PRIMARY KEY, url TEXT);
    CREATE TABLE messages (ROWID INTEGER PRIMARY KEY, global_message_id INTEGER, sender INTEGER, mailbox INTEGER, date_sent INTEGER, date_received INTEGER, deleted INTEGER DEFAULT 0, unsubscribe_type INTEGER DEFAULT 0, list_id_hash INTEGER DEFAULT 0);
    CREATE TABLE recipients (ROWID INTEGER PRIMARY KEY, message INTEGER, address INTEGER, type INTEGER, position INTEGER);
    CREATE TABLE labels (message_id INTEGER, mailbox_id INTEGER);
  `)
  const a = db.prepare(`INSERT INTO addresses VALUES (?, ?, ?)`)
  a.run(1, 'Voce@Kith.test', 'Você'); a.run(2, 'joao@acme.com', 'João Silva'); a.run(3, 'ana@exemplo.com', ''); a.run(4, 'news@loja.com', 'Loja'); a.run(5, 'spam@ruim.com', 'Spam'); a.run(6, 'no-reply@banco.com', 'Banco')
  const mb = db.prepare(`INSERT INTO mailboxes VALUES (?, ?)`)
  mb.run(1, 'imap://UUID-1/%5BGmail%5D/All%20Mail'); mb.run(2, 'imap://UUID-1/INBOX'); mb.run(3, 'imap://UUID-1/%5BGmail%5D/Sent%20Mail'); mb.run(4, 'imap://UUID-1/%5BGmail%5D/Spam'); mb.run(5, 'ews://UUID-2/Itens%20Enviados')
  const m = db.prepare(`INSERT INTO messages (ROWID, global_message_id, sender, mailbox, date_sent, date_received, unsubscribe_type, list_id_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
  const unix = (iso: string) => Date.parse(iso) / 1000
  // seus enviados (três, pra o Kith saber que você é você), um com cópia pra Ana
  m.run(1, 101, 1, 1, unix('2026-11-01T10:00:00Z'), null, 0, 0)
  m.run(2, 102, 1, 1, unix('2026-11-02T10:00:00Z'), null, 0, 0)
  m.run(3, 103, 1, 5, unix('2026-11-03T10:00:00Z'), null, 0, 0)
  m.run(4, 104, 2, 1, unix('2026-11-04T10:00:00Z'), unix('2026-11-04T10:00:05Z'), 0, 0) // João te escreveu
  m.run(5, 104, 2, 2, unix('2026-11-04T10:00:00Z'), unix('2026-11-04T10:00:05Z'), 0, 0) // a mesma, na caixa de entrada
  m.run(6, 105, 4, 1, unix('2026-11-05T10:00:00Z'), null, 2, 0) // newsletter
  m.run(7, 106, 5, 4, unix('2026-11-06T10:00:00Z'), null, 0, 0) // spam
  m.run(8, 107, 6, 1, unix('2026-11-07T10:00:00Z'), null, 0, 0) // no-reply
  const r = db.prepare(`INSERT INTO recipients (message, address, type, position) VALUES (?, ?, ?, ?)`)
  r.run(1, 2, 0, 0); r.run(1, 3, 1, 1); r.run(2, 2, 0, 0); r.run(3, 3, 0, 0); r.run(4, 1, 0, 0); r.run(5, 1, 0, 0); r.run(6, 1, 0, 0); r.run(7, 1, 0, 0); r.run(8, 1, 0, 0)
  const l = db.prepare(`INSERT INTO labels VALUES (?, ?)`)
  l.run(1, 3); l.run(2, 3); l.run(4, 2)
  db.close()
}

/** Calendar.sqlitedb: uma reunião aceita, uma recusada, uma cancelada, uma grande e uma só sua. */
export function buildCalendarDb(file: string) {
  const db = fresh(file)
  db.exec(`
    CREATE TABLE Store (ROWID INTEGER PRIMARY KEY, name TEXT, type INTEGER, disabled INTEGER DEFAULT 0);
    CREATE TABLE Calendar (ROWID INTEGER PRIMARY KEY, store_id INTEGER, title TEXT, self_identity_email TEXT);
    CREATE TABLE CalendarItem (ROWID INTEGER PRIMARY KEY, summary TEXT, start_date REAL, end_date REAL, all_day INTEGER, calendar_id INTEGER, status INTEGER, entity_type INTEGER, organizer_id INTEGER, self_attendee_id INTEGER, unique_identifier TEXT, hidden INTEGER DEFAULT 0);
    CREATE TABLE Participant (ROWID INTEGER PRIMARY KEY, entity_type INTEGER, type INTEGER, status INTEGER, role INTEGER, identity_id INTEGER, owner_id INTEGER, email TEXT, is_self INTEGER);
    CREATE TABLE Identity (display_name TEXT, address TEXT, first_name TEXT, last_name TEXT);
  `)
  db.prepare(`INSERT INTO Store VALUES (1, 'Google', 2, 0)`).run()
  db.prepare(`INSERT INTO Calendar VALUES (1, 1, 'Trabalho', 'voce@kith.test')`).run()
  const ev = db.prepare(`INSERT INTO CalendarItem (ROWID, summary, start_date, calendar_id, status, entity_type, organizer_id, self_attendee_id, unique_identifier) VALUES (?, ?, ?, 1, ?, 2, ?, ?, ?)`)
  const id = db.prepare(`INSERT INTO Identity (rowid, display_name, address) VALUES (?, ?, ?)`)
  const p = db.prepare(`INSERT INTO Participant (ROWID, entity_type, type, status, identity_id, owner_id, email, is_self) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
  id.run(1, 'João Silva', 'mailto:joao@acme.com'); id.run(2, 'Você', 'mailto:voce@kith.test'); id.run(3, 'Sala 3', 'mailto:sala3@resource.calendar.google.com'); id.run(4, null, 'mailto:bia@acme.com')
  // 1) João organizou, você aceitou; a sala fica de fora
  ev.run(1, 'Parceria', sec('2026-11-10T14:00:00Z'), 1, 11, 12, 'UID-1')
  p.run(11, 8, 1, 1, 1, 1, 'joao@acme.com', 0); p.run(12, 7, 1, 1, 2, 1, 'voce@kith.test', 1); p.run(13, 7, 3, 1, 3, 1, 'sala3@resource.calendar.google.com', 0)
  // 2) você recusou
  ev.run(2, 'Recusada', sec('2026-11-11T14:00:00Z'), 1, 21, 22, 'UID-2')
  p.run(21, 8, 1, 1, 1, 2, 'joao@acme.com', 0); p.run(22, 7, 1, 2, 2, 2, 'voce@kith.test', 1)
  // 3) cancelada
  ev.run(3, 'Cancelada', sec('2026-11-12T14:00:00Z'), 3, 31, 0, 'UID-3')
  p.run(31, 8, 1, 1, 1, 3, 'joao@acme.com', 0)
  // 4) você organizou, a Bia (sem nome) foi convidada
  ev.run(4, 'Café', sec('2026-11-13T12:00:00Z'), 1, 41, 0, 'UID-4')
  p.run(41, 8, 1, 1, 2, 4, 'voce@kith.test', 1); p.run(42, 7, 1, 0, 4, 4, 'bia@acme.com', 0)
  // 5) all hands com 20 pessoas
  ev.run(5, 'All hands', sec('2026-11-14T15:00:00Z'), 1, 51, 0, 'UID-5')
  for (let i = 0; i < 20; i++) p.run(500 + i, 7, 1, 1, null, 5, `pessoa${i}@grande.com`, 0)
  db.close()
}
