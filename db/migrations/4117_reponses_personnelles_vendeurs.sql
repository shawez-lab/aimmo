-- DS082b · Réponse personnelle d'un mandant, jamais décision collective ni signature [R57, R161, R165].
CREATE TABLE IF NOT EXISTS seller_offer_responses (
  id TEXT PRIMARY KEY,
  network_id TEXT NOT NULL REFERENCES networks (id) ON DELETE RESTRICT,
  offer_id TEXT NOT NULL REFERENCES offer_register (id) ON DELETE RESTRICT,
  person_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('acceptee', 'refusee')),
  responded_at TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor LIKE 'client:%'),
  UNIQUE (offer_id, person_id),
  FOREIGN KEY (person_id, network_id) REFERENCES persons (id, network_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS seller_offer_responses_person ON seller_offer_responses (network_id, person_id, responded_at);
CREATE TRIGGER IF NOT EXISTS seller_offer_responses_network BEFORE INSERT ON seller_offer_responses
WHEN NEW.network_id IS NOT (SELECT network_id FROM offer_register WHERE id = NEW.offer_id)
BEGIN SELECT RAISE(ABORT, 'seller_offer_responses : réseau différent'); END;
CREATE TRIGGER IF NOT EXISTS seller_offer_responses_fige BEFORE UPDATE ON seller_offer_responses
BEGIN SELECT RAISE(ABORT, 'seller_offer_responses : rien ne change'); END;
CREATE TRIGGER IF NOT EXISTS seller_offer_responses_garde BEFORE DELETE ON seller_offer_responses
BEGIN SELECT RAISE(ABORT, 'seller_offer_responses : rien ne s''efface'); END;
