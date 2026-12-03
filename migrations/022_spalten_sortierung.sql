-- Sortierung pro Spalte (12.11.2026): Karten stehen automatisch nach Priorität, umstellbar im Spaltenmenü.
-- prio = Priorität (hoch zuerst), faellig = Fälligkeit (früheste zuerst), neu = neueste zuerst (in „Erledigt“: zuletzt erledigt),
-- manuell = eigene Reihenfolge. Innerhalb gleicher Werte gilt immer die eigene Reihenfolge (position).
ALTER TABLE board_columns ADD COLUMN IF NOT EXISTS sort text NOT NULL DEFAULT 'prio';
ALTER TABLE board_columns DROP CONSTRAINT IF EXISTS board_columns_sort_check;
ALTER TABLE board_columns ADD CONSTRAINT board_columns_sort_check CHECK (sort IN ('prio', 'faellig', 'neu', 'manuell'));
-- „Erledigt“ zeigt das zuletzt Erledigte oben, nach Priorität wäre es dort durcheinander
UPDATE board_columns SET sort = 'neu' WHERE role = 'done';
