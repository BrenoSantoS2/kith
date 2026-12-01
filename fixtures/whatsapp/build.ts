import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

const APPLE = 978307200
const t = (iso: string) => Date.parse(iso) / 1000 - APPLE

/** Gera um ChatStorage.sqlite fake no formato real (subset das colunas).
 *  Com `withAddressBook`, cria também o ContactsV2.sqlite irmão (agenda do WhatsApp). */
export function buildChatStorage(file: string, { withAddressBook = true } = {}) {
  for (const suf of ['', '-wal', '-shm']) fs.rmSync(file + suf, { force: true })
  const db = new Database(file)
  db.exec(`
    CREATE TABLE ZWACHATSESSION (Z_PK INTEGER PRIMARY KEY, ZCONTACTJID TEXT, ZPARTNERNAME TEXT, ZLASTMESSAGEDATE REAL, ZSESSIONTYPE INTEGER);
    CREATE TABLE ZWAMESSAGE (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZISFROMME INTEGER, ZMESSAGEDATE REAL, ZFROMJID TEXT, ZGROUPMEMBER INTEGER, ZMESSAGETYPE INTEGER, ZTEXT TEXT);
    CREATE TABLE ZWAGROUPMEMBER (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZMEMBERJID TEXT, ZCONTACTNAME TEXT);
    CREATE TABLE ZWAPROFILEPUSHNAME (Z_PK INTEGER PRIMARY KEY, ZJID TEXT, ZPUSHNAME TEXT);
    CREATE TABLE ZWAPROFILEPICTUREITEM (Z_PK INTEGER PRIMARY KEY, ZJID TEXT, ZPATH TEXT);
  `)
  const s = db.prepare(`INSERT INTO ZWACHATSESSION VALUES (?, ?, ?, NULL, ?)`)
  s.run(1, '5511987654321@s.whatsapp.net', 'João Silva', 0) // 1:1 com 9
  s.run(2, '552187654321@s.whatsapp.net', 'Maria Antiga', 0) // JID antigo sem o 9
  s.run(3, '120363000000000001@g.us', 'Família', 1)
  s.run(4, 'status@broadcast', null, 3)
  const g = db.prepare(`INSERT INTO ZWAGROUPMEMBER VALUES (?, ?, ?, ?)`)
  g.run(10, 3, '5511987654321@s.whatsapp.net', null)
  g.run(11, 3, '99999999999999@lid', 'Primo Oculto')
  g.run(12, 3, '5511911112222@s.whatsapp.net', null)
  g.run(13, 3, '88888888888888@lid', null) // resolvido pela agenda
  db.prepare(`INSERT INTO ZWAPROFILEPUSHNAME VALUES (1, '5511911112222@s.whatsapp.net', 'Tia Push')`).run()
  // foto: João tem miniatura baixada; Tia tem referência mas o app ainda não baixou o arquivo
  const pics = db.prepare(`INSERT INTO ZWAPROFILEPICTUREITEM VALUES (?, ?, ?)`)
  pics.run(1, '5511987654321@s.whatsapp.net', 'Media/Profile/5511987654321-111')
  pics.run(2, '5511911112222@s.whatsapp.net', 'Media/Profile/5511911112222-222')
  pics.run(3, '120363000000000001@g.us', 'Media/Profile/120363000000000001-333')
  const profileDir = path.join(path.dirname(file), 'Media/Profile')
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.mkdirSync(profileDir, { recursive: true })
  fs.writeFileSync(path.join(profileDir, '5511987654321-111.thumb'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))
  fs.writeFileSync(path.join(profileDir, '120363000000000001-333.thumb'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
  const m = db.prepare(`INSERT INTO ZWAMESSAGE VALUES (?, ?, ?, ?, ?, ?, ?, 'texto que não deve ser importado')`)
  m.run(100, 1, 0, t('2024-01-10T12:00:00Z'), '5511987654321@s.whatsapp.net', null, 0)
  m.run(101, 1, 1, t('2024-01-10T12:01:00Z'), null, null, 0)
  m.run(102, 1, 1, t('2024-03-05T08:30:00Z'), null, null, 0)
  m.run(103, 2, 0, t('2023-12-31T23:59:59Z'), '552187654321@s.whatsapp.net', null, 0)
  m.run(104, 3, 0, t('2024-02-01T10:00:00Z'), '120363000000000001@g.us', 11, 0) // @lid
  m.run(105, 3, 1, t('2024-02-01T10:05:00Z'), null, null, 0)
  m.run(106, 3, 0, t('2024-02-01T10:06:00Z'), '120363000000000001@g.us', 12, 0)
  m.run(107, 3, 0, t('2024-02-01T09:00:00Z'), null, null, 6) // evento de sistema
  m.run(108, 4, 0, t('2024-02-01T09:00:00Z'), null, null, 0) // status
  m.run(109, 3, 0, t('2024-02-02T10:00:00Z'), '120363000000000001@g.us', 13, 0) // @lid resolvido
  m.run(110, 3, 0, t('2024-02-02T10:01:00Z'), '120363000000000001@g.us', null, 10) // aviso de sistema
  db.close()

  const abFile = path.join(path.dirname(file), 'ContactsV2.sqlite')
  fs.rmSync(abFile, { force: true })
  if (!withAddressBook) return
  const ab = new Database(abFile)
  ab.exec(`CREATE TABLE ZWAADDRESSBOOKCONTACT (Z_PK INTEGER PRIMARY KEY, ZFULLNAME TEXT, ZLID TEXT, ZPHONENUMBER TEXT, ZWHATSAPPID TEXT)`)
  ab.prepare(`INSERT INTO ZWAADDRESSBOOKCONTACT VALUES (1, 'Tio Agenda', '88888888888888@lid', '+55 11 95555-4444', '5511955554444@s.whatsapp.net')`).run()
  ab.close()
}
