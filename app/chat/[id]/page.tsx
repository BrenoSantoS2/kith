import { notFound } from 'next/navigation'
import { getDb } from '@/db'
import { isInterrupted, loadMessages, toUiTurns } from '@/lib/chat/agent'
import { isRunning } from '@/lib/chat/runs'
import { anthropicKey, kithLicense } from '@/lib/settings'
import ChatScreen, { type ChatListItem } from '../chat-screen'

export const dynamic = 'force-dynamic'

export default async function ChatThread({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id)
  const db = getDb()
  if (!Number.isInteger(id) || !db.prepare(`SELECT 1 FROM chat WHERE id = ?`).get(id)) notFound()
  const chats = db.prepare(`SELECT id, title, updated_at updatedAt FROM chat ORDER BY updated_at DESC LIMIT 100`).all() as ChatListItem[]
  return <ChatScreen key={id} chatId={id} chats={chats} initial={toUiTurns(db, loadMessages(db, id), id)} hasKey={!!anthropicKey(db) || !!kithLicense(db)} viaKith={!anthropicKey(db) && !!kithLicense(db)} running={isRunning(id)} interrupted={isInterrupted(db, id)} />
}
