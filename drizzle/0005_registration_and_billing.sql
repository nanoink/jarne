ALTER TABLE jarne_invitations ALTER COLUMN email DROP NOT NULL;
ALTER TABLE jarne_invitations ADD CONSTRAINT jarne_admin_invitation_email CHECK (role <> 'admin' OR email IS NOT NULL);
CREATE UNIQUE INDEX jarne_organization_cpf ON jarne_organizations ((payload->>'cpf')) WHERE payload->>'cpf' <> '';
DROP INDEX jarne_company_cnpj;
CREATE UNIQUE INDEX jarne_company_cnpj ON jarne_organizations ((nullif(regexp_replace(upper(payload->>'cnpj'),'[^A-Z0-9]','','g'),'')));
--> statement-breakpoint
CREATE FUNCTION public.jarne_accept_registration_invite(invite_hash text, auth_email text, auth_name text, registration jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
 actor text:=public.jarne_actor_id();
 inv public.jarne_invitations%ROWTYPE;
 existing public.jarne_profiles%ROWTYPE;
 target_org text;
BEGIN
 IF actor IS NULL OR actor='' OR COALESCE(auth_email,'')='' THEN RAISE EXCEPTION 'Session required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor,0));
 SELECT * INTO inv FROM public.jarne_invitations WHERE token_hash=invite_hash FOR UPDATE;
 IF NOT FOUND OR inv.revoked OR inv.accepted_at IS NOT NULL OR inv.expires_at<=now()
    OR (inv.email IS NOT NULL AND lower(inv.email)<>lower(auth_email)) THEN RAISE EXCEPTION 'Invitation invalid'; END IF;
 SELECT * INTO existing FROM public.jarne_profiles WHERE user_id=actor FOR UPDATE;
 target_org:=inv.organization_id;
 IF target_org IS NOT NULL AND EXISTS(SELECT 1 FROM public.jarne_organizations WHERE id=target_org AND payload->>'active'='false') THEN
   RAISE EXCEPTION 'Organization inactive';
 END IF;
 IF existing.user_id IS NOT NULL AND (NOT existing.active OR (
    (existing.role<>inv.role OR existing.organization_id IS DISTINCT FROM target_org) AND
    (existing.role<>'cliente' OR EXISTS(SELECT 1 FROM public.jarne_organizations WHERE id=existing.organization_id AND (payload->>'personType' IS NOT NULL OR coalesce(payload->>'cnpj','')<>''))
    OR EXISTS(SELECT 1 FROM public.jarne_records WHERE organization_id=existing.organization_id)
    OR EXISTS(SELECT 1 FROM public.jarne_documents WHERE organization_id=existing.organization_id AND NOT deleted)))) THEN
   RAISE EXCEPTION 'Existing account requires administrative migration';
 END IF;
 IF inv.role='cliente' AND target_org IS NULL THEN
   IF registration IS NULL OR registration->>'personType' IS NULL THEN RAISE EXCEPTION 'Registration required'; END IF;
   target_org:=gen_random_uuid()::text;
   INSERT INTO public.jarne_organizations(id,payload,created_by)
   VALUES(target_org,registration || jsonb_build_object('id',target_org),actor);
 END IF;
 IF existing.user_id IS NOT NULL AND existing.organization_id IS DISTINCT FROM target_org THEN
   DELETE FROM public.jarne_memberships WHERE user_id=actor;
 END IF;
 INSERT INTO public.jarne_profiles(user_id,email,name,role,organization_id)
 VALUES(actor,lower(auth_email),auth_name,inv.role,target_org)
 ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,name=excluded.name,role=excluded.role,organization_id=excluded.organization_id;
 IF inv.role='cliente' THEN
   INSERT INTO public.jarne_memberships(user_id,organization_id,member_role)
   VALUES(actor,target_org,CASE WHEN inv.organization_id IS NULL THEN 'owner' ELSE 'member' END) ON CONFLICT DO NOTHING;
 END IF;
 IF inv.role='prestador' THEN
   INSERT INTO public.jarne_partners(user_id,payload) VALUES(actor,jsonb_build_object('name',auth_name,'role',coalesce(nullif(inv.payload->>'title',''),'Especialista'),'service',inv.payload->>'service','credential','','active',true)) ON CONFLICT(user_id) DO NOTHING;
 END IF;
 UPDATE public.jarne_invitations SET accepted_at=now(),email=coalesce(email,lower(auth_email)) WHERE id=inv.id;
 INSERT INTO public.jarne_audit(id,actor_id,action,entity_id,organization_id,details)
 VALUES(gen_random_uuid()::text,actor,'invitation.accept',inv.id,target_org,jsonb_build_object('role',inv.role));
END $$;
REVOKE ALL ON FUNCTION public.jarne_accept_registration_invite(text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jarne_accept_registration_invite(text,text,text,jsonb) TO vereda_runtime;
--> statement-breakpoint
CREATE TABLE jarne_monthly_prices (
 person_type text PRIMARY KEY CHECK (person_type IN ('PF','PJ')),
 amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 500 AND 100000000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jarne_monthly_checkouts (
 id text PRIMARY KEY,
 organization_id text NOT NULL REFERENCES jarne_organizations(id),
 environment text NOT NULL CHECK (environment IN ('sandbox','production')),
 amount_cents integer NOT NULL CHECK (amount_cents > 0),
 checkout_id text UNIQUE,
 subscription_id text UNIQUE,
 status text NOT NULL CHECK (status IN ('creating','pending','active','cancelled','expired','failed')),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX jarne_monthly_one_open ON jarne_monthly_checkouts(organization_id,environment) WHERE status IN ('creating','pending','active');
CREATE TABLE jarne_monthly_payments (
 id text PRIMARY KEY,
 checkout_ref text NOT NULL REFERENCES jarne_monthly_checkouts(id),
 amount_cents integer NOT NULL,
 due_date date NOT NULL,
 status text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jarne_monthly_events (id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE jarne_monthly_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_monthly_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_monthly_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_monthly_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY jarne_monthly_prices_read ON jarne_monthly_prices FOR SELECT USING (NULLIF(jarne_actor_id(),'') IS NOT NULL);
CREATE POLICY jarne_monthly_prices_write ON jarne_monthly_prices FOR ALL USING (jarne_is_admin()) WITH CHECK (jarne_is_admin());
CREATE POLICY jarne_monthly_checkout_read ON jarne_monthly_checkouts FOR SELECT USING (jarne_is_admin() OR jarne_is_member(organization_id) OR current_setting('app.asaas_webhook',true)='on');
CREATE POLICY jarne_monthly_checkout_write ON jarne_monthly_checkouts FOR ALL USING (jarne_is_member(organization_id) OR current_setting('app.asaas_webhook',true)='on') WITH CHECK (jarne_is_member(organization_id) OR current_setting('app.asaas_webhook',true)='on');
CREATE POLICY jarne_monthly_payments_read ON jarne_monthly_payments FOR SELECT USING (EXISTS(SELECT 1 FROM jarne_monthly_checkouts c WHERE c.id=checkout_ref));
CREATE POLICY jarne_monthly_payments_write ON jarne_monthly_payments FOR ALL USING (current_setting('app.asaas_webhook',true)='on') WITH CHECK (current_setting('app.asaas_webhook',true)='on');
CREATE POLICY jarne_monthly_events_write ON jarne_monthly_events FOR ALL USING (current_setting('app.asaas_webhook',true)='on') WITH CHECK (current_setting('app.asaas_webhook',true)='on');
GRANT SELECT,INSERT,UPDATE ON jarne_monthly_prices,jarne_monthly_checkouts,jarne_monthly_payments TO vereda_runtime;
GRANT SELECT,INSERT ON jarne_monthly_events TO vereda_runtime;
