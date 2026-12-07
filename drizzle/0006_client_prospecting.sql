CREATE TABLE jarne_client_prospect_searches (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  filters jsonb NOT NULL,
  leads jsonb NOT NULL,
  total integer NOT NULL CHECK (total >= 0),
  result_count integer NOT NULL CHECK (result_count BETWEEN 0 AND 150),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX jarne_client_prospect_searches_owner ON jarne_client_prospect_searches(owner_id, created_at);
--> statement-breakpoint
CREATE TABLE jarne_client_prospect_deliveries (
  organization_id text NOT NULL REFERENCES jarne_organizations(id),
  lead_key text NOT NULL,
  search_id text NOT NULL REFERENCES jarne_client_prospect_searches(id),
  sent_by text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, lead_key)
);
--> statement-breakpoint
ALTER TABLE jarne_client_prospect_searches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE jarne_client_prospect_deliveries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY jarne_client_prospect_searches_owner_only ON jarne_client_prospect_searches
  FOR ALL USING (owner_id = jarne_actor_id() AND jarne_is_admin())
  WITH CHECK (owner_id = jarne_actor_id() AND jarne_is_admin());
--> statement-breakpoint
CREATE POLICY jarne_client_prospect_deliveries_sender_only ON jarne_client_prospect_deliveries
  FOR ALL USING (sent_by = jarne_actor_id() AND jarne_is_admin())
  WITH CHECK (
    sent_by = jarne_actor_id() AND jarne_is_admin() AND EXISTS (
      SELECT 1 FROM jarne_client_prospect_searches WHERE id = search_id
    )
  );
--> statement-breakpoint
REVOKE ALL ON jarne_client_prospect_searches, jarne_client_prospect_deliveries FROM PUBLIC, vereda_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON jarne_client_prospect_searches, jarne_client_prospect_deliveries TO vereda_runtime;
