// Schema "migration": idempotente, aplicado em toda abertura do banco.
export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS source_import (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  file_path TEXT,
  imported_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  stats_json TEXT,
  errors_json TEXT
);

CREATE TABLE IF NOT EXISTS contact (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  display_name TEXT,
  display_name_raw TEXT,
  first_name TEXT,
  last_name TEXT,
  company TEXT,
  position TEXT,
  profile_url TEXT,
  handle TEXT,
  connected_on TEXT,
  extra_json TEXT NOT NULL DEFAULT '{}',
  import_id INTEGER REFERENCES source_import(id),
  UNIQUE (source, source_id)
);

CREATE TABLE IF NOT EXISTS contact_phone (
  contact_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  raw TEXT NOT NULL,
  e164 TEXT,
  match_key TEXT,
  UNIQUE (contact_id, raw)
);
CREATE INDEX IF NOT EXISTS contact_phone_match ON contact_phone(match_key);

CREATE TABLE IF NOT EXISTS contact_email (
  contact_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  UNIQUE (contact_id, email)
);
CREATE INDEX IF NOT EXISTS contact_email_email ON contact_email(email);

CREATE TABLE IF NOT EXISTS thread (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  source_thread_id TEXT NOT NULL,
  title TEXT,
  is_group INTEGER NOT NULL DEFAULT 0,
  member_count INTEGER,
  UNIQUE (source, source_thread_id)
);

CREATE TABLE IF NOT EXISTS thread_member (
  thread_id INTEGER NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  -- 0 = ex-membro (saiu do grupo, ou só aparece como remetente de mensagens antigas)
  active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (thread_id, contact_id)
);
CREATE INDEX IF NOT EXISTS thread_member_contact ON thread_member(contact_id);

-- uma linha por mensagem. ext_id garante idempotência. O texto (quando há) fica em message_text.
CREATE TABLE IF NOT EXISTS interaction (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contact(id) ON DELETE CASCADE,
  thread_id INTEGER REFERENCES thread(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  UNIQUE (source, ext_id)
);
CREATE INDEX IF NOT EXISTS interaction_contact ON interaction(contact_id, timestamp);
CREATE INDEX IF NOT EXISTS interaction_thread ON interaction(thread_id);

-- Texto das mensagens (WhatsApp). Busca por message_fts (sem acento, sem caixa).
CREATE TABLE IF NOT EXISTS message_text (
  interaction_id INTEGER PRIMARY KEY REFERENCES interaction(id) ON DELETE CASCADE,
  body TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS message_fts USING fts5(body, content='message_text', content_rowid='interaction_id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS message_text_ai AFTER INSERT ON message_text BEGIN
  INSERT INTO message_fts(rowid, body) VALUES (new.interaction_id, new.body);
END;
CREATE TRIGGER IF NOT EXISTS message_text_ad AFTER DELETE ON message_text BEGIN
  INSERT INTO message_fts(message_fts, rowid, body) VALUES ('delete', old.interaction_id, old.body);
END;
CREATE TRIGGER IF NOT EXISTS message_text_au AFTER UPDATE ON message_text BEGIN
  INSERT INTO message_fts(message_fts, rowid, body) VALUES ('delete', old.interaction_id, old.body);
  INSERT INTO message_fts(rowid, body) VALUES (new.interaction_id, new.body);
END;

-- Materializado (recalculado ao fim de cada import) pra busca rápida.
-- tier/score/circles vêm do mapeamento (db/mapping.ts).
CREATE TABLE IF NOT EXISTS contact_stats (
  contact_id INTEGER PRIMARY KEY REFERENCES contact(id) ON DELETE CASCADE,
  msg_total INTEGER NOT NULL DEFAULT 0,
  msg_out INTEGER NOT NULL DEFAULT 0,
  msg_in INTEGER NOT NULL DEFAULT 0,
  first_interaction TEXT,
  last_interaction TEXT,
  thread_count INTEGER NOT NULL DEFAULT 0,
  group_count INTEGER NOT NULL DEFAULT 0,
  phones TEXT,
  emails TEXT,
  search TEXT,
  tier TEXT NOT NULL DEFAULT 'periferia' CHECK (tier IN ('proximo', 'conhecido', 'periferia')),
  score REAL NOT NULL DEFAULT 0,
  group_msgs INTEGER NOT NULL DEFAULT 0,
  small_groups INTEGER NOT NULL DEFAULT 0,
  named INTEGER NOT NULL DEFAULT 0,
  is_self INTEGER NOT NULL DEFAULT 0,
  circles TEXT,
  primary_circle_key TEXT,
  -- pessoa unificada (db/people.ts): o contato "principal" do grupo. NULL/igual = ele mesmo.
  person_id INTEGER,
  link_method TEXT,
  link_score REAL,
  sources TEXT,
  company TEXT,
  position TEXT,
  -- contato da pessoa cuja foto mostrar (agenda > WhatsApp > outros)
  photo_id INTEGER,
  -- classificação profissional (db/classify.ts)
  sector TEXT,
  subsector TEXT,
  func TEXT,
  seniority TEXT,
  company_key TEXT
);
CREATE INDEX IF NOT EXISTS contact_stats_company ON contact_stats(company_key);

-- Empresas (derivado): uma linha por empresa onde alguém da sua rede trabalha.
CREATE TABLE IF NOT EXISTS company (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sector TEXT NOT NULL,
  subsector TEXT,
  people INTEGER NOT NULL,
  known INTEGER NOT NULL,
  close INTEGER NOT NULL,
  decision_makers INTEGER NOT NULL,
  best_tier TEXT NOT NULL,
  best_contact_id INTEGER,
  last_interaction TEXT,
  score REAL NOT NULL,
  -- logo: arquivo em public/logos ou domínio pro Brandfetch (db/logos.ts)
  logo_file TEXT,
  domain TEXT,
  domain_source TEXT
);

-- Correções do usuário (setor e domínio de uma empresa). Sobrevivem a reimportação.
CREATE TABLE IF NOT EXISTS company_label (
  key TEXT PRIMARY KEY,
  sector TEXT,
  subsector TEXT,
  domain TEXT
);
CREATE INDEX IF NOT EXISTS contact_stats_person ON contact_stats(person_id);
CREATE INDEX IF NOT EXISTS contact_stats_tier ON contact_stats(tier, score DESC);

-- Círculos: derivados, apagados e recriados a cada mapeamento.
--   grupos     = grupos pequenos com muita gente em comum, fundidos
--   empresa    = mesma empresa (LinkedIn / agenda)
--   comunidade = grupo grande (> SMALL_GROUP_MAX membros)
CREATE TABLE IF NOT EXISTS circle (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('grupos', 'empresa', 'comunidade')),
  name TEXT NOT NULL,
  auto_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  known_size INTEGER NOT NULL,
  msg_total INTEGER NOT NULL DEFAULT 0,
  msg_out INTEGER NOT NULL DEFAULT 0,
  last_interaction TEXT,
  score REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS circle_thread (
  circle_id INTEGER NOT NULL REFERENCES circle(id) ON DELETE CASCADE,
  thread_id INTEGER NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
  PRIMARY KEY (circle_id, thread_id)
);
CREATE TABLE IF NOT EXISTS circle_member (
  circle_id INTEGER NOT NULL REFERENCES circle(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  weight REAL NOT NULL,
  msgs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (circle_id, contact_id)
);
CREATE INDEX IF NOT EXISTS circle_member_contact ON circle_member(contact_id);

-- Decisões do usuário sobre "é a mesma pessoa?". Chave = "fonte:source_id" (estável entre imports),
-- par ordenado (a < b). Sobrevivem a reimportação.
CREATE TABLE IF NOT EXISTS match_decision (
  a_key TEXT NOT NULL,
  b_key TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('same', 'different')),
  decided_at TEXT NOT NULL,
  PRIMARY KEY (a_key, b_key)
);

-- Candidatos pendentes de revisão (derivado, recriado a cada mapeamento).
CREATE TABLE IF NOT EXISTS match_candidate (
  a_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  b_id INTEGER NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  score REAL NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (a_id, b_id)
);

-- Edições do usuário: sobrevivem a qualquer reimportação/remapeamento.
CREATE TABLE IF NOT EXISTS circle_label (
  key TEXT PRIMARY KEY,
  name TEXT,
  hidden INTEGER NOT NULL DEFAULT 0
);

-- Configurações do app (chave da API etc.). Só local.
CREATE TABLE IF NOT EXISTS setting (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Chat com o Claude: conversas e mensagens (conteúdo no formato da API, pra reenviar como está).
CREATE TABLE IF NOT EXISTS chat (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- system prompt congelado na criação: o raciocínio do modelo fica preso a ele (mudar invalida o histórico)
  system_prompt TEXT,
  system_prompt_quick TEXT
);
CREATE TABLE IF NOT EXISTS chat_message (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  usage_json TEXT -- consumo da chamada (só mensagens do assistente), pra medir custo por pergunta
);
CREATE INDEX IF NOT EXISTS chat_message_chat ON chat_message(chat_id, id);

-- Rede curada à mão. Não entra no refresh do import e não altera contato/interação importados.
CREATE TABLE IF NOT EXISTS manual_network_person (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  linkedin_url TEXT,
  company TEXT,
  role TEXT,
  experience TEXT,
  network_size TEXT,
  capital_access TEXT,
  closeness TEXT,
  sectors_json TEXT NOT NULL DEFAULT '[]',
  circles_json TEXT NOT NULL DEFAULT '[]',
  relationship_types_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  next_contact_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS manual_network_person_linkedin
  ON manual_network_person(linkedin_url) WHERE linkedin_url IS NOT NULL;

CREATE TABLE IF NOT EXISTS manual_network_interaction (
  id INTEGER PRIMARY KEY,
  person_id INTEGER NOT NULL REFERENCES manual_network_person(id) ON DELETE CASCADE,
  "date" TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS manual_network_interaction_person
  ON manual_network_interaction(person_id, "date");
`
