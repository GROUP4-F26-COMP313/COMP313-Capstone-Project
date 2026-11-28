-- Ephemeral Chat System
-- Feature #206 | User Stories #249-#256

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY,

  type TEXT NOT NULL
    CHECK (type IN ('direct', 'group')),

  name TEXT,
  avatar_url TEXT,

  created_by UUID NOT NULL REFERENCES users (id),

  retention_seconds INTEGER NOT NULL DEFAULT 604800
    CHECK (retention_seconds > 0),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id UUID NOT NULL
    REFERENCES conversations (id) ON DELETE CASCADE,

  user_id UUID NOT NULL REFERENCES users (id),

  role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('admin', 'member')),

  retention_seconds INTEGER NOT NULL DEFAULT 604800
    CHECK (retention_seconds > 0),

  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY,

  conversation_id UUID NOT NULL
    REFERENCES conversations (id) ON DELETE CASCADE,

  sender_id UUID NOT NULL REFERENCES users (id),

  content TEXT NOT NULL
    CHECK (
      char_length(btrim(content)) BETWEEN 1 AND 4000
    ),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  expires_at TIMESTAMPTZ NOT NULL
    DEFAULT (NOW() + INTERVAL '7 days'),

  CHECK (expires_at > created_at)
);

-- Retrieve conversations belonging to a user.
CREATE INDEX IF NOT EXISTS conversation_members_user_idx
  ON conversation_members (user_id);

-- Retrieve conversation messages in chronological order.
CREATE INDEX IF NOT EXISTS messages_conversation_idx
  ON messages (conversation_id, created_at, id);

-- Efficiently locate expired messages.
CREATE INDEX IF NOT EXISTS messages_expiration_idx
  ON messages (expires_at);