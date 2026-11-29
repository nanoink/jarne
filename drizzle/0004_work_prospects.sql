ALTER TABLE jarne_records DROP CONSTRAINT jarne_record_kind;
--> statement-breakpoint
ALTER TABLE jarne_records ADD CONSTRAINT jarne_record_kind CHECK (kind IN ('requests','works','leads','prospects','workProspects','tickets','notifications'));
--> statement-breakpoint
ALTER TABLE jarne_records ADD CONSTRAINT jarne_work_prospect_no_tenant CHECK (kind <> 'workProspects' OR (organization_id IS NULL AND assigned_to IS NULL AND owner_id IS NULL));
