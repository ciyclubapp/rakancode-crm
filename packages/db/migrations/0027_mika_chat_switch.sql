-- 14 Dec 2026. Mika per chat, from the Inbox (decision 0008, "Autopilot per chat"): a person who may write in
-- a chat can make Mika attend it (whatever the number's switch says), with how long she waits after the team
-- writes (0 = straight away, default 3 hours), or stop Mika for that lead. NULL = follow the number's switch.
ALTER TABLE conversations
  ADD COLUMN mika_mode text CHECK (mika_mode IN ('on', 'off')),
  ADD COLUMN mika_resume_hours smallint NOT NULL DEFAULT 3 CHECK (mika_resume_hours BETWEEN 0 AND 72),
  ADD COLUMN mika_mode_by uuid REFERENCES users(id),
  ADD COLUMN mika_mode_at timestamptz;
