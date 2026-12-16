-- 008_unique_shows_screen_slot.sql
-- Safely deduplicate any overlapping (screen_id, starts_at) shows (preferring booked shows, then lowest id)
-- before adding the unique constraint required for idempotent ON CONFLICT DO NOTHING show creation.

DELETE FROM shows s
WHERE EXISTS (
  SELECT 1 FROM shows s2
  WHERE s2.screen_id = s.screen_id
    AND s2.starts_at = s.starts_at
    AND (
      (EXISTS (SELECT 1 FROM bookings b2 WHERE b2.show_id = s2.id) AND NOT EXISTS (SELECT 1 FROM bookings b1 WHERE b1.show_id = s.id))
      OR (
        EXISTS (SELECT 1 FROM bookings b2 WHERE b2.show_id = s2.id) = EXISTS (SELECT 1 FROM bookings b1 WHERE b1.show_id = s.id)
        AND s2.id < s.id
      )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shows_screen_starts_at ON shows(screen_id, starts_at);
