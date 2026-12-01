import { describe, expect, it } from 'vitest'
import { extractRelations, fixMojibake } from '.'
import { dmFromHtml, parseHtmlDate, relationsFromHtml, syncedContactsFromHtml } from './html'

const box = (inner: string) => `<div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">${inner}</div>`
const page = (title: string, items: string[]) => `<html><head><title>${title}</title></head><body><main class="_a706" role="main">${items.join('')}</main></body></html>`

describe('Instagram em HTML', () => {
  it('datas', () => {
    expect(new Date(parseHtmlDate('Nov 14, 2026 1:56 pm')!).toISOString()).toBe('2026-11-14T13:56:00.000Z')
    expect(new Date(parseHtmlDate('Jan 02, 2026 12:05 am')!).toISOString()).toBe('2026-01-02T00:05:00.000Z')
    expect(parseHtmlDate('ontem')).toBeNull()
  })
  it('seguidores (link) e seguindo (h2)', () => {
    const followers = page('Followers', [box('<div class="_a6-p"><div><div><a target="_blank" href="https://www.instagram.com/icomaluli">icomaluli</a></div><div>Nov 14, 2026 1:56 pm</div></div></div>')])
    const following = page('Following', [box('<h2 class="_3-95 _2pim _a6-h _a6-i">sophiauton</h2><div class="_a6-p"><div><div><a target="_blank" href="https://www.instagram.com/_u/sophiauton">https://www.instagram.com/_u/sophiauton</a></div><div>Nov 11, 2026 11:00 am</div></div></div>')])
    expect(extractRelations(relationsFromHtml(followers))).toEqual([{ username: 'icomaluli', href: 'https://www.instagram.com/icomaluli', ts: '2026-11-14T13:56:00.000Z' }])
    expect(extractRelations(relationsFromHtml(following))[0]).toMatchObject({ username: 'sophiauton' })
  })
  it('DM: remetente e hora de cada mensagem', () => {
    const dm = dmFromHtml(page('Lia Mo&#xe7;o', [
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Ana Souza</h2><div class="_3-95 _a6-p">oi</div><div class="_3-94 _a6-o">Jul 25, 2026 8:38 pm</div>'),
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Lia Moço</h2><div class="_3-95 _a6-p">oi!</div><div class="_3-94 _a6-o">Jul 25, 2026 8:40 pm</div>'),
    ]))
    expect(dm.title).toBe('Lia Moço')
    expect(dm.messages.map((m) => m.sender_name)).toEqual(['Ana Souza', 'Lia Moço'])
    expect(dm.messages[1].timestamp_ms).toBe(Date.UTC(2026, 6, 25, 20, 40))
  })
  it('DM: texto da mensagem, sem tags', () => {
    const dm = dmFromHtml(page('Mari', [
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Mari</h2><div class="_3-95 _a6-p"><div><div></div><div>muitas conquistas &amp; hoje</div><div></div><div></div></div></div><div class="_3-94 _a6-o">Nov 16, 2026 5:23 pm</div>'),
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Mari</h2><div class="_3-95 _a6-p"><div><div></div><div></div><div></div><div></div></div></div><div class="_3-94 _a6-o">Nov 16, 2026 5:24 pm</div>'),
    ]))
    expect(dm.messages.map((m) => m.content)).toEqual(['muitas conquistas & hoje', undefined])
  })
  it('JSON do Instagram: desfaz UTF-8 lido como latin1', () => {
    expect(fixMojibake('NÃ£o sei, vÃ´')).toBe('Não sei, vô')
    expect(fixMojibake('Não sei')).toBe('Não sei')
  })
  it('DM em grupo: participantes do cabeçalho, sem remetentes falsos', () => {
    const dm = dmFromHtml(page('Acme', [
      box('<h2 class="_a6-h">Participants: Ana Souza, Fernando Mendes, Rafael Mendes and Bruno Costa</h2>'),
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Group Invite Link: On</h2><div class="_a6-p">x</div>'),
      box('<h2 class="_3-95 _2pim _a6-h _a6-i">Bruno Costa</h2><div class="_3-95 _a6-p">oi</div><div class="_3-94 _a6-o">Jul 25, 2026 8:38 pm</div>'),
    ]))
    expect(dm.participants).toEqual(['Ana Souza', 'Fernando Mendes', 'Rafael Mendes', 'Bruno Costa'])
    expect(dm.messages.map((m) => m.sender_name)).toEqual(['Bruno Costa'])
  })
  it('agenda sincronizada', () => {
    const html = page('Synced', [box('<div class="_a6-p"><table><tr><td colspan="2" class="_2pin _a6_q">First Name<div><div>Fer Mendes</div></div></td></tr><tr><td colspan="2" class="_2pin _a6_q">Contact Information<div><div>11900000000</div></div></td></tr></table></div>')])
    expect(syncedContactsFromHtml(html)).toEqual([{ name: 'Fer Mendes', phones: ['11900000000'], emails: [] }])
  })
})
