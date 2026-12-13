-- 14 Dec 2026. Mika autopilot (decision 0008, "Autopilot"): per WhatsApp number, Mika may answer leads
-- herself. Off by default; switched on and off by people allowed to manage WhatsApp numbers. Mika steps
-- back when a person from the team writes in the chat, and hands a chat over (mika_handoff_at) when the lead
-- asks for prices, a person, or something she doesn't know. Every reply she sends is marked 'autopilot'.
ALTER TABLE channel_accounts
  ADD COLUMN mika_autopilot boolean NOT NULL DEFAULT false,
  ADD COLUMN mika_autopilot_at timestamptz,
  ADD COLUMN mika_autopilot_by uuid REFERENCES users(id);

ALTER TABLE conversations
  ADD COLUMN mika_handoff_at timestamptz,
  ADD COLUMN mika_handoff_reason text CHECK (length(mika_handoff_reason) <= 300);

ALTER TABLE messages DROP CONSTRAINT messages_mika_draft_check;
ALTER TABLE messages ADD CONSTRAINT messages_mika_draft_check CHECK (mika_draft IN ('as_is', 'edited', 'autopilot'));

ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_kind_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK (kind IN ('draft', 'summary', 'insight', 'brief', 'autopilot'));
