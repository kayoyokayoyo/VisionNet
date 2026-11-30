CREATE OR REPLACE FUNCTION public.create_system_links() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 INSERT INTO public.tracking_links(saas_id,code,name,channel,link_mode,system_kind) VALUES(NEW.id,'sysu'||substr(replace(gen_random_uuid()::text,'-',''),1,10),'Système','unknown','direct','unknown') ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.event_source_link(_saas uuid, _user text, _visitor text, _ref text, _link uuid, _at timestamptz)
RETURNS uuid LANGUAGE sql STABLE SET search_path = public AS $$
 SELECT candidate.id FROM (
  SELECT l.id, 1 priority, e.created_at touched FROM public.events e JOIN public.tracking_links l ON l.id=e.link_id AND l.saas_id=e.saas_id AND l.system_kind IS NULL WHERE e.saas_id=_saas AND e.event_type<>'visit' AND e.external_user_id=_user AND e.created_at<=_at
  UNION ALL
  SELECT l.id, 2, e.created_at FROM public.events e JOIN public.tracking_links l ON l.id=e.link_id AND l.saas_id=e.saas_id AND l.system_kind IS NULL WHERE e.saas_id=_saas AND _visitor IS NOT NULL AND e.visitor_id=_visitor AND e.created_at BETWEEN _at-interval '30 days' AND _at
  UNION ALL
  SELECT l.id, 3, _at FROM public.tracking_links l WHERE l.saas_id=_saas AND l.code=_ref AND l.system_kind IS NULL
  UNION ALL
  SELECT l.id, 4, _at FROM public.tracking_links l WHERE l.saas_id=_saas AND l.id=_link AND l.system_kind IS NULL
  UNION ALL
  SELECT l.id, 5, _at FROM public.tracking_links l WHERE l.saas_id=_saas AND l.system_kind='unknown'
 ) candidate ORDER BY priority,touched,id LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.event_source_link(uuid,text,text,text,uuid,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.event_source_link(uuid,text,text,text,uuid,timestamptz) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.normalize_event_source() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 NEW.link_id := public.event_source_link(NEW.saas_id, CASE WHEN NEW.event_type='visit' THEN NULL ELSE NEW.external_user_id END, NEW.visitor_id, NEW.ref_code, NEW.link_id, NEW.created_at);
 RETURN NEW;
END $$;
CREATE TRIGGER events_normalize_source BEFORE INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION public.normalize_event_source();
CREATE INDEX IF NOT EXISTS events_visitor_source_idx ON public.events(saas_id,visitor_id,created_at) WHERE visitor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_user_source_idx ON public.events(saas_id,external_user_id,created_at);
COMMENT ON FUNCTION public.event_source_link(uuid,text,text,text,uuid,timestamptz) IS 'Shared first-touch attribution: known user, known visitor within 30 days, valid reference, valid supplied link, system. Never infer a channel without matching evidence.';