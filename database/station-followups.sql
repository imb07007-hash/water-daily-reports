-- Station follow-up register. Additive: does not alter existing operational or maintenance tables.
BEGIN;
CREATE TABLE public.station_followups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 station_id text NOT NULL REFERENCES public.stations(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('observation','incident','permit','document')),
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 3 AND 180),
 description text NOT NULL DEFAULT '' CHECK(char_length(description)<=6000),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','high','critical')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','closed')),
 responsible text NOT NULL DEFAULT '' CHECK(char_length(responsible)<=180),
 due_date date,
 event_start timestamptz,
 event_end timestamptz,
 reference_url text CHECK(reference_url IS NULL OR (char_length(reference_url)<=1500 AND reference_url ~ '^https://[^[:space:]]+$')),
 resolution text NOT NULL DEFAULT '' CHECK(char_length(resolution)<=6000),
 created_by uuid NOT NULL DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(event_end IS NULL OR (event_start IS NOT NULL AND event_end>=event_start)),
 CHECK(status<>'closed' OR char_length(btrim(resolution))>=3),
 CHECK(kind<>'document' OR reference_url IS NOT NULL)
);
CREATE INDEX station_followups_scope_idx ON public.station_followups(station_id,kind,created_at DESC);
CREATE INDEX station_followups_open_idx ON public.station_followups(station_id,due_date) WHERE status<>'closed';
ALTER TABLE public.station_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.station_followups FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.station_followups TO authenticated;
GRANT INSERT(station_id,kind,title,description,priority,responsible,due_date,event_start,event_end,reference_url) ON public.station_followups TO authenticated;
GRANT UPDATE(status,resolution,event_end) ON public.station_followups TO authenticated;
CREATE POLICY followups_read_scope ON public.station_followups FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=(SELECT auth.uid()) AND a.role IN ('admin','superadmin'))
 OR EXISTS(SELECT 1 FROM public.station_users s WHERE s.user_id=(SELECT auth.uid()) AND s.station_id=station_followups.station_id)
 OR EXISTS(SELECT 1 FROM public.maintenance_users m WHERE m.user_id=(SELECT auth.uid()) AND m.station_id=station_followups.station_id AND station_followups.kind<>'permit')
);
CREATE POLICY followups_create_scope ON public.station_followups FOR INSERT TO authenticated WITH CHECK (
 created_by=(SELECT auth.uid()) AND status='open' AND
 EXISTS(SELECT 1 FROM public.stations st WHERE st.id=station_followups.station_id AND st.active)
 AND (
 EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=(SELECT auth.uid()) AND a.role IN ('admin','superadmin'))
 OR EXISTS(SELECT 1 FROM public.station_users s WHERE s.user_id=(SELECT auth.uid()) AND s.station_id=station_followups.station_id)
 OR EXISTS(SELECT 1 FROM public.maintenance_users m WHERE m.user_id=(SELECT auth.uid()) AND m.station_id=station_followups.station_id AND station_followups.kind<>'permit')
 ));
CREATE POLICY followups_update_manager ON public.station_followups FOR UPDATE TO authenticated
 USING (EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=(SELECT auth.uid()) AND a.role IN ('admin','superadmin')))
 WITH CHECK (EXISTS(SELECT 1 FROM public.admin_users a WHERE a.user_id=(SELECT auth.uid()) AND a.role IN ('admin','superadmin')));
CREATE FUNCTION public.station_followups_update_stamp() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
 BEGIN NEW.updated_at=pg_catalog.now();NEW.updated_by=auth.uid();RETURN NEW;END; $$;
REVOKE ALL ON FUNCTION public.station_followups_update_stamp() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER station_followups_stamp BEFORE UPDATE ON public.station_followups FOR EACH ROW EXECUTE FUNCTION public.station_followups_update_stamp();
COMMIT;
