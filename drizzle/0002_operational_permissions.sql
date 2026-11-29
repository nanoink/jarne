CREATE POLICY jarne_staff_notification ON jarne_records FOR INSERT
 WITH CHECK(kind='notifications' AND created_by=jarne_actor_id() AND jarne_request_access(payload->>'requestId'));
--> statement-breakpoint
CREATE FUNCTION public.jarne_set_active(target text, enabled boolean) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT jarne_is_admin() OR target=jarne_actor_id() THEN RAISE EXCEPTION 'Action denied'; END IF;
 UPDATE jarne_profiles SET active=enabled WHERE user_id=target;
 IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
 INSERT INTO jarne_audit(id,actor_id,action,entity_id,details)
 VALUES(gen_random_uuid()::text,jarne_actor_id(),'user.active',target,jsonb_build_object('active',enabled));
END $$;
REVOKE ALL ON FUNCTION jarne_set_active(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jarne_set_active(text,boolean) TO vereda_runtime;
