-- Keep the original RPC for older clients. New clients persist an ID before sending.
CREATE TABLE public.meal_log_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mutation_id text NOT NULL,
  meal_id uuid NOT NULL,
  PRIMARY KEY (user_id, mutation_id)
);
-- Keep receipts after a meal is deleted so late retries cannot recreate it.
ALTER TABLE public.meal_log_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meal_log_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.meal_log_receipts TO authenticated;
CREATE POLICY own_receipts ON public.meal_log_receipts
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY insert_own_receipts ON public.meal_log_receipts
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE FUNCTION public.log_meal_once(
  p_user_id uuid, p_mutation_id text, p_meal_type text, p_logged_at timestamptz,
  p_day_start timestamptz, p_day_end timestamptz, p_detection_source text,
  p_items jsonb, p_label jsonb DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  saved_id uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id
     OR NULLIF(trim(p_mutation_id), '') IS NULL THEN
    RAISE EXCEPTION 'Invalid meal owner or mutation ID';
  END IF;

  -- Serialize writes for one account, including first inserts into a daily group.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  SELECT meal_id INTO saved_id FROM public.meal_log_receipts
    WHERE user_id = p_user_id AND mutation_id = p_mutation_id;
  IF FOUND THEN
    RETURN saved_id;
  END IF;

  SELECT meal_id INTO STRICT saved_id FROM public.log_meal_with_items(
    p_meal_type, p_logged_at, p_day_start, p_day_end, p_detection_source, p_items, p_label
  );
  INSERT INTO public.meal_log_receipts(user_id, mutation_id, meal_id)
    VALUES (p_user_id, p_mutation_id, saved_id);
  RETURN saved_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_meal_once FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_meal_once TO authenticated;
