import { getDb } from '@/db'
import { anthropicKey, kithLicense } from '@/lib/settings'
import ChatScreen, { type ChatListItem } from './chat-screen'

export const dynamic = 'force-dynamic'

export default function ChatPage() {
  const db = getDb()
  const chats = db.prepare(`SELECT id, title, updated_at updatedAt FROM chat ORDER BY updated_at DESC LIMIT 100`).all() as ChatListItem[]
  return <ChatScreen key="new" chatId={null} chats={chats} initial={[]} hasKey={!!anthropicKey(db) || !!kithLicense(db)} viaKith={!anthropicKey(db) && !!kithLicense(db)} />
}
