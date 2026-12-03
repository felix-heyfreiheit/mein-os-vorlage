-- Spalte „Freigabe nötig“: Petrol statt Gelb (11.11.2026). Nur wenn noch die Standardfarbe drin steht.
UPDATE board_columns SET color = '#2b7a92' WHERE role = 'review' AND color = 'gelb';
