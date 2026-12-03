-- Eigene Reihenfolge der Karten pro Tag in „Planen“ (23.11.2026). Getrennt von position,
-- damit Umsortieren im Wochenplan das Kanban nicht verschiebt. NULL = noch nie sortiert (dann Prio).
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_order integer;
