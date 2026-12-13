-- 13 Dec 2026. White-label look: each brand's own logo, colour and contact details, shown to its people
-- in place of Rakancode's. Logos are small PNG/JPEG/WebP images stored inline (no SVG: it can carry script).
ALTER TABLE brands
  ADD COLUMN logo          text CHECK (logo IS NULL OR (logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' AND length(logo) <= 300000)),
  ADD COLUMN accent_color  text CHECK (accent_color ~ '^#[0-9A-F]{6}$'),
  ADD COLUMN website       text CHECK (length(website) <= 200 AND website ~ '^https?://'),
  ADD COLUMN contact_email text CHECK (length(contact_email) <= 200 AND contact_email = lower(contact_email)),
  ADD COLUMN contact_phone text CHECK (contact_phone ~ '^[0-9]{8,15}$');
