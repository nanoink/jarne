CREATE OR REPLACE FUNCTION public.jarne_accept_invite(invite_hash text,auth_email text,auth_name text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor text:=public.jarne_actor_id(); inv public.jarne_invitations%ROWTYPE; existing public.jarne_profiles%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor='' THEN RAISE EXCEPTION 'Session required'; END IF;
 SELECT * INTO inv FROM public.jarne_invitations WHERE token_hash=invite_hash FOR UPDATE;
 IF NOT FOUND OR inv.revoked OR inv.accepted_at IS NOT NULL OR inv.expires_at<=now() OR lower(inv.email)<>lower(auth_email) THEN RAISE EXCEPTION 'Invitation invalid'; END IF;
 SELECT * INTO existing FROM public.jarne_profiles WHERE user_id=actor FOR UPDATE;
 IF FOUND AND (existing.role<>inv.role OR existing.organization_id IS DISTINCT FROM inv.organization_id) AND (existing.role<>'cliente' OR EXISTS(SELECT 1 FROM public.jarne_records WHERE organization_id=existing.organization_id) OR EXISTS(SELECT 1 FROM public.jarne_documents WHERE organization_id=existing.organization_id AND NOT deleted)) THEN RAISE EXCEPTION 'Existing account requires administrative migration'; END IF;
 IF existing.user_id IS NOT NULL AND (existing.role<>inv.role OR existing.organization_id IS DISTINCT FROM inv.organization_id) THEN DELETE FROM public.jarne_memberships WHERE user_id=actor; END IF;
 IF inv.role='cliente' AND inv.organization_id IS NULL THEN RAISE EXCEPTION 'Organization required'; END IF;
 INSERT INTO public.jarne_profiles(user_id,email,name,role,organization_id) VALUES(actor,lower(auth_email),auth_name,inv.role,inv.organization_id)
 ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,name=excluded.name,role=excluded.role,organization_id=excluded.organization_id,active=true;
 IF inv.role='cliente' THEN INSERT INTO public.jarne_memberships(user_id,organization_id,member_role) VALUES(actor,inv.organization_id,'member') ON CONFLICT DO NOTHING; END IF;
 IF inv.role='prestador' THEN INSERT INTO public.jarne_partners(user_id,payload) VALUES(actor,jsonb_build_object('name',auth_name,'role',coalesce(inv.payload->>'title','Especialista'),'service',coalesce(inv.payload->>'service','engenharia'),'credential',coalesce(inv.payload->>'credential',''),'active',true)) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload; END IF;
 UPDATE public.jarne_invitations SET accepted_at=now() WHERE id=inv.id;
 INSERT INTO public.jarne_audit(id,actor_id,action,entity_id,details) VALUES(gen_random_uuid()::text,actor,'invitation.accept',inv.id,jsonb_build_object('role',inv.role));
END $$;
--> statement-breakpoint
CREATE FUNCTION public.jarne_provider_available(provider_id text, category text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.jarne_profiles p JOIN public.jarne_partners s ON s.user_id=p.user_id WHERE p.user_id=provider_id AND p.active AND p.role='prestador' AND s.payload->>'service'=category AND coalesce((s.payload->>'active')::boolean,true))
$$;
REVOKE ALL ON FUNCTION jarne_provider_available(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jarne_provider_available(text,text) TO vereda_runtime;
