CREATE TABLE form_requests (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT,
  news_opt_in INTEGER NOT NULL CHECK (news_opt_in IN (0, 1)),
  notice_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'needs_review')),
  last_enqueued_at TEXT,
  provider_id TEXT,
  sent_at TEXT,
  UNIQUE (project, email)
);

CREATE INDEX form_requests_pending ON form_requests (status, last_enqueued_at);
