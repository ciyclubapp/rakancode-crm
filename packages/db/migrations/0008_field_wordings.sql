-- 12 Dec 2026. Each pipeline field can say which form wordings it catches, so "Preferred City or State"
-- or "Mesej" lands in the right field instead of the extras. aliases: exact keys (lower_snake_case);
-- match_pattern: a regular expression tried on the key when no field claims it exactly.
ALTER TABLE pipeline_fields ADD COLUMN aliases text[] NOT NULL DEFAULT '{}';
ALTER TABLE pipeline_fields ADD COLUMN match_pattern text;

-- The "basic" pipeline's enquiry field, for brands that already have it.
UPDATE pipeline_fields SET aliases = '{message,enquiry_message,mesej}', match_pattern = 'message|enquiry|inquiry|comment|question|remark|mesej'
 WHERE key = 'enquiry' AND match_pattern IS NULL;
