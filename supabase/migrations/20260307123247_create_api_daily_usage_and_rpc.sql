-- API daily usage tracking
CREATE TABLE IF NOT EXISTS api_daily_usage (
  date       DATE NOT NULL,
  provider   TEXT NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(date, provider)
);

CREATE OR REPLACE FUNCTION increment_api_usage(p_provider TEXT, p_date DATE)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO api_daily_usage (date, provider, call_count)
  VALUES (p_date, p_provider, 1)
  ON CONFLICT (date, provider)
  DO UPDATE SET call_count = api_daily_usage.call_count + 1;
END;
$$;;
