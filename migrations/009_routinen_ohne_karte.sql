-- Routinen (geplante Aufgaben) bekommen keine Karte mehr.
-- Karten, die entstanden sind, bevor der Server Routinen am Prompt erkannt hat, fallen weg.
UPDATE claude_sessions s
SET scheduled_task = COALESCE(substring(t.title from 'name="([^"]+)"'), 'geplante-aufgabe'), task_id = NULL
FROM tasks t
WHERE t.id = s.task_id AND t.title LIKE '<scheduled-task%' AND t.owner = 'claude' AND t.source = 'session';

DELETE FROM tasks WHERE title LIKE '<scheduled-task%' AND owner = 'claude' AND source = 'session';
