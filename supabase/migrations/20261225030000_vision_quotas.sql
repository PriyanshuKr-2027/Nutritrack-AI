-- Existing call_count remains the voice counter. Old mixed usage cannot be split.
ALTER TABLE public.user_daily_usage ADD COLUMN IF NOT EXISTS photo_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.consume_photo(p_user_id uuid, p_date date, p_daily_limit integer)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF p_daily_limit IS NULL OR p_daily_limit <= 0 THEN RETURN false; END IF;
  INSERT INTO public.user_daily_usage AS u (user_id, date, photo_count)
  VALUES (p_user_id, p_date, 1)
  ON CONFLICT (user_id, date) DO UPDATE SET photo_count = u.photo_count + 1
  WHERE u.photo_count < p_daily_limit;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_vision_attempt(p_provider text, p_date date, p_budget integer)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF p_budget IS NULL OR p_budget <= 0 THEN RETURN false; END IF;
  INSERT INTO public.api_daily_usage AS u (date, provider, call_count)
  VALUES (p_date, p_provider, 1)
  ON CONFLICT (date, provider) DO UPDATE SET call_count = u.call_count + 1
  WHERE u.call_count < p_budget;
  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_photo(uuid,date,integer), public.reserve_vision_attempt(text,date,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_photo(uuid,date,integer), public.reserve_vision_attempt(text,date,integer) TO service_role;
