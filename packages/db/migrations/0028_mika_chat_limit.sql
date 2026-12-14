-- 14 Dec 2026. How many autopilot replies Mika may send in one chat in 24 hours, per brand (decision 0008).
-- NULL = no daily limit. A loop guard stays in code whatever this says (20 replies in one hour).
ALTER TABLE brands ADD COLUMN mika_chat_daily_limit smallint DEFAULT 8 CHECK (mika_chat_daily_limit IS NULL OR mika_chat_daily_limit BETWEEN 1 AND 500);
