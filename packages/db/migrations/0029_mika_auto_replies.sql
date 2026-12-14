-- 14 Dec 2026. Mika and automatic replies (decision 0008): how many of the lead's messages in this chat looked
-- like an auto-responder (a business's away message, a menu, the same text again). On the third, Mika hands
-- the chat to the team without replying.
ALTER TABLE conversations ADD COLUMN mika_auto_replies smallint NOT NULL DEFAULT 0 CHECK (mika_auto_replies >= 0);
