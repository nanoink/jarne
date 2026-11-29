CREATE TABLE "jarne_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"entity_id" text NOT NULL,
	"organization_id" text,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jarne_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"request_id" text,
	"uploaded_by" text NOT NULL,
	"object_key" text NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"category" text DEFAULT 'Geral' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jarne_documents_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
CREATE TABLE "jarne_invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"organization_id" text,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jarne_invitations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "jarne_memberships" (
	"user_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"member_role" text DEFAULT 'member' NOT NULL,
	CONSTRAINT "jarne_memberships_user_id_organization_id_pk" PRIMARY KEY("user_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "jarne_organizations" (
	"id" text PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jarne_partners" (
	"user_id" text PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jarne_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'cliente' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"organization_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jarne_records" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"organization_id" text,
	"assigned_to" text,
	"created_by" text NOT NULL,
	"owner_id" text,
	"payload" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jarne_documents" ADD CONSTRAINT "jarne_documents_organization_id_jarne_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."jarne_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_documents" ADD CONSTRAINT "jarne_documents_request_id_jarne_records_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."jarne_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_invitations" ADD CONSTRAINT "jarne_invitations_organization_id_jarne_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."jarne_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_memberships" ADD CONSTRAINT "jarne_memberships_user_id_jarne_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."jarne_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_memberships" ADD CONSTRAINT "jarne_memberships_organization_id_jarne_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."jarne_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_partners" ADD CONSTRAINT "jarne_partners_user_id_jarne_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."jarne_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_profiles" ADD CONSTRAINT "jarne_profiles_organization_id_jarne_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."jarne_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_records" ADD CONSTRAINT "jarne_records_organization_id_jarne_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."jarne_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarne_records" ADD CONSTRAINT "jarne_records_assigned_to_jarne_profiles_user_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."jarne_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jarne_documents_tenant" ON "jarne_documents" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "jarne_documents_request" ON "jarne_documents" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "jarne_records_tenant_kind" ON "jarne_records" USING btree ("organization_id","kind");--> statement-breakpoint
CREATE INDEX "jarne_records_assigned" ON "jarne_records" USING btree ("assigned_to");
--> statement-breakpoint
ALTER TABLE jarne_profiles ADD CONSTRAINT jarne_profile_role CHECK (role IN ('cliente','prestador','admin'));
--> statement-breakpoint
ALTER TABLE jarne_invitations ADD CONSTRAINT jarne_invitation_role CHECK (role IN ('cliente','prestador','admin'));
--> statement-breakpoint
ALTER TABLE jarne_records ADD CONSTRAINT jarne_record_kind CHECK (kind IN ('requests','works','leads','prospects','tickets','notifications'));
--> statement-breakpoint
CREATE UNIQUE INDEX jarne_company_cnpj ON jarne_organizations ((nullif(regexp_replace(payload->>'cnpj','[^0-9]','','g'),'')));
--> statement-breakpoint
CREATE FUNCTION public.jarne_actor_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('app.user_id',true) $$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.jarne_profiles WHERE user_id=public.jarne_actor_id() AND role='admin' AND active)
$$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_is_member(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.jarne_memberships m JOIN public.jarne_profiles p ON p.user_id=m.user_id WHERE m.user_id=public.jarne_actor_id() AND m.organization_id=org_id AND p.active)
$$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_request_access(record_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.jarne_records r WHERE r.id=record_id AND r.kind='requests' AND (public.jarne_is_admin() OR public.jarne_is_member(r.organization_id) OR EXISTS(SELECT 1 FROM public.jarne_profiles p WHERE p.user_id=public.jarne_actor_id() AND p.active AND p.role='prestador' AND r.assigned_to=p.user_id)))
$$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_organization_access(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.jarne_is_admin() OR public.jarne_is_member(org_id) OR EXISTS(SELECT 1 FROM public.jarne_records r JOIN public.jarne_profiles p ON p.user_id=r.assigned_to WHERE r.organization_id=org_id AND r.kind='requests' AND r.assigned_to=public.jarne_actor_id() AND p.active AND p.role='prestador')
$$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_initialize_user(auth_email text, auth_name text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor text:=public.jarne_actor_id(); new_org text;
BEGIN
 IF actor IS NULL OR actor='' THEN RAISE EXCEPTION 'Session required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor,0));
 IF EXISTS(SELECT 1 FROM public.jarne_profiles WHERE user_id=actor) THEN RETURN; END IF;
 new_org:=gen_random_uuid()::text;
 INSERT INTO public.jarne_organizations(id,payload,created_by) VALUES(new_org,jsonb_build_object('id',new_org,'name','Minha empresa','shortName','Minha empresa','contact',auth_name,'email',auth_email,'cnpj','','phone','','city','','state','','segment','','team','','active',true),actor);
 INSERT INTO public.jarne_profiles(user_id,email,name,role,organization_id) VALUES(actor,lower(auth_email),auth_name,'cliente',new_org);
 INSERT INTO public.jarne_memberships(user_id,organization_id,member_role) VALUES(actor,new_org,'owner');
END $$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_invite_preview(invite_hash text) RETURNS TABLE(email text,role text,organization_name text,expires_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT i.email,i.role,o.payload->>'shortName',i.expires_at FROM public.jarne_invitations i LEFT JOIN public.jarne_organizations o ON o.id=i.organization_id WHERE i.token_hash=invite_hash AND NOT i.revoked AND i.accepted_at IS NULL AND i.expires_at>now()
$$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_accept_invite(invite_hash text,auth_email text,auth_name text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor text:=public.jarne_actor_id(); inv public.jarne_invitations%ROWTYPE; existing public.jarne_profiles%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor='' THEN RAISE EXCEPTION 'Session required'; END IF;
 SELECT * INTO inv FROM public.jarne_invitations WHERE token_hash=invite_hash FOR UPDATE;
 IF NOT FOUND OR inv.revoked OR inv.accepted_at IS NOT NULL OR inv.expires_at<=now() OR lower(inv.email)<>lower(auth_email) THEN RAISE EXCEPTION 'Invitation invalid'; END IF;
 SELECT * INTO existing FROM public.jarne_profiles WHERE user_id=actor FOR UPDATE;
 IF FOUND AND (existing.role<>inv.role OR existing.organization_id IS DISTINCT FROM inv.organization_id) AND (existing.role<>'cliente' OR EXISTS(SELECT 1 FROM public.jarne_records WHERE organization_id=existing.organization_id)) THEN RAISE EXCEPTION 'Existing account requires administrative migration'; END IF;
 IF inv.role='cliente' AND inv.organization_id IS NULL THEN RAISE EXCEPTION 'Organization required'; END IF;
 INSERT INTO public.jarne_profiles(user_id,email,name,role,organization_id) VALUES(actor,lower(auth_email),auth_name,inv.role,inv.organization_id)
 ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,name=excluded.name,role=excluded.role,organization_id=excluded.organization_id,active=true;
 IF inv.role='cliente' THEN INSERT INTO public.jarne_memberships(user_id,organization_id,member_role) VALUES(actor,inv.organization_id,'member') ON CONFLICT DO NOTHING; END IF;
 IF inv.role='prestador' THEN INSERT INTO public.jarne_partners(user_id,payload) VALUES(actor,jsonb_build_object('name',auth_name,'role',coalesce(inv.payload->>'title','Especialista'),'service',coalesce(inv.payload->>'service','engenharia'),'credential',coalesce(inv.payload->>'credential',''),'active',true)) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload; END IF;
 UPDATE public.jarne_invitations SET accepted_at=now() WHERE id=inv.id;
 INSERT INTO public.jarne_audit(id,actor_id,action,entity_id,details) VALUES(gen_random_uuid()::text,actor,'invitation.accept',inv.id,jsonb_build_object('role',inv.role));
END $$;
--> statement-breakpoint
ALTER TABLE jarne_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_partners FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_records FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE jarne_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE jarne_audit FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY jarne_profiles_read ON jarne_profiles FOR SELECT USING(user_id=jarne_actor_id() OR jarne_is_admin());
CREATE POLICY jarne_organizations_access ON jarne_organizations FOR SELECT USING(jarne_organization_access(id));
CREATE POLICY jarne_organizations_create ON jarne_organizations FOR INSERT WITH CHECK(jarne_is_admin() AND created_by=jarne_actor_id());
CREATE POLICY jarne_organizations_edit ON jarne_organizations FOR UPDATE USING(jarne_is_admin() OR jarne_is_member(id)) WITH CHECK(jarne_is_admin() OR jarne_is_member(id));
CREATE POLICY jarne_memberships_read ON jarne_memberships FOR SELECT USING(user_id=jarne_actor_id() OR jarne_is_admin());
CREATE POLICY jarne_partners_read ON jarne_partners FOR SELECT USING(jarne_actor_id() IS NOT NULL AND jarne_actor_id()<>'');
CREATE POLICY jarne_partners_edit ON jarne_partners FOR UPDATE USING(user_id=jarne_actor_id() OR jarne_is_admin()) WITH CHECK(user_id=jarne_actor_id() OR jarne_is_admin());
CREATE POLICY jarne_records_access ON jarne_records FOR ALL
 USING(jarne_is_admin() OR (kind<>'prospects' AND jarne_is_member(organization_id)) OR (kind='requests' AND assigned_to=jarne_actor_id()) OR (kind IN ('tickets','notifications') AND owner_id=jarne_actor_id()))
 WITH CHECK(jarne_is_admin() OR (kind<>'prospects' AND jarne_is_member(organization_id)) OR (kind='requests' AND assigned_to=jarne_actor_id()) OR (kind IN ('tickets','notifications') AND owner_id=jarne_actor_id()));
CREATE POLICY jarne_documents_access ON jarne_documents FOR ALL
 USING(jarne_is_admin() OR jarne_is_member(organization_id) OR (request_id IS NOT NULL AND jarne_request_access(request_id)))
 WITH CHECK(jarne_is_admin() OR jarne_is_member(organization_id) OR (request_id IS NOT NULL AND jarne_request_access(request_id)));
CREATE POLICY jarne_invitations_admin ON jarne_invitations FOR ALL USING(jarne_is_admin()) WITH CHECK(jarne_is_admin());
CREATE POLICY jarne_audit_read ON jarne_audit FOR SELECT USING(jarne_is_admin());
CREATE POLICY jarne_audit_write ON jarne_audit FOR INSERT WITH CHECK(actor_id=jarne_actor_id());
--> statement-breakpoint
REVOKE ALL ON FUNCTION jarne_is_admin(),jarne_is_member(text),jarne_request_access(text),jarne_organization_access(text),jarne_initialize_user(text,text),jarne_invite_preview(text),jarne_accept_invite(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jarne_is_admin(),jarne_is_member(text),jarne_request_access(text),jarne_organization_access(text),jarne_initialize_user(text,text),jarne_invite_preview(text),jarne_accept_invite(text,text,text) TO vereda_runtime;
GRANT SELECT ON jarne_profiles,jarne_memberships TO vereda_runtime;
GRANT SELECT,INSERT,UPDATE ON jarne_organizations TO vereda_runtime;
GRANT SELECT,UPDATE ON jarne_partners TO vereda_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON jarne_records,jarne_documents,jarne_invitations TO vereda_runtime;
GRANT SELECT,INSERT ON jarne_audit TO vereda_runtime;
