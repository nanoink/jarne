ALTER POLICY jarne_monthly_prices_read ON jarne_monthly_prices TO vereda_runtime USING (true);
--> statement-breakpoint
ALTER TABLE jarne_monthly_checkouts
  ADD COLUMN flow text NOT NULL DEFAULT 'hosted' CHECK (flow IN ('hosted','transparent')),
  ADD COLUMN customer_id text;
