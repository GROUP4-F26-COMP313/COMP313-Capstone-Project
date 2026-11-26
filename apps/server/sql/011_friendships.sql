-- Friendship system for FR-018 and Feature #204.
-- Friendships require mutual acceptance.

CREATE TABLE IF NOT EXISTS friendships (
  id UUID PRIMARY KEY,
  requester_id UUID NOT NULL REFERENCES users (id),
  addressee_id UUID NOT NULL REFERENCES users (id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,

  CHECK (requester_id <> addressee_id),

  CHECK (
    (status = 'pending' AND accepted_at IS NULL)
    OR
    (status = 'accepted' AND accepted_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_key
  ON friendships (
    LEAST(requester_id, addressee_id),
    GREATEST(requester_id, addressee_id)
  );

CREATE INDEX IF NOT EXISTS friendships_requester_idx
  ON friendships (requester_id);

CREATE INDEX IF NOT EXISTS friendships_addressee_idx
  ON friendships (addressee_id);