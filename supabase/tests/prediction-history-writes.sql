-- Run as database owner after migrations 001–016 on a disposable database.
-- No hosted state or real accounts are needed; every fixture is rolled back.
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a1760000-0000-0000-0000-000000000001', 'predict-a@example.test', '{"username":"predict_a"}'),
  ('a1760000-0000-0000-0000-000000000002', 'predict-b@example.test', '{"username":"predict_b"}');
INSERT INTO public.prediction_history
  (id, user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date)
VALUES
  ('a1760000-0000-0000-0000-000000000021', 'a1760000-0000-0000-0000-000000000001', 'SYNTH.NS', '1month', 'LSTM', 100, 101, 50, now()),
  ('a1760000-0000-0000-0000-000000000022', 'a1760000-0000-0000-0000-000000000002', 'SYNTH.NS', '1month', 'LSTM', 100, 102, 50, now());
CREATE TEMP TABLE seeded_history AS SELECT * FROM public.prediction_history;

SET LOCAL ROLE anon;
DO $$
DECLARE statement TEXT; denied BOOLEAN;
BEGIN
  FOREACH statement IN ARRAY ARRAY[
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date) VALUES (''a1760000-0000-0000-0000-000000000001'', ''SYNTH.NS'', ''1month'', ''LSTM'', 1, 1, 0, now())',
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date) VALUES (NULL, ''SYNTH.NS'', ''1month'', ''LSTM'', 1, 1, 0, now())',
    'UPDATE public.prediction_history SET status = ''expired''',
    'DELETE FROM public.prediction_history',
    'TRUNCATE public.prediction_history'
  ] LOOP
    denied := false;
    BEGIN
      EXECUTE statement;
    EXCEPTION WHEN insufficient_privilege THEN denied := true;
    END;
    ASSERT denied, format('anonymous clients must not write prediction history: %s', statement);
  END LOOP;
END;
$$;

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'a1760000-0000-0000-0000-000000000001', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE statement TEXT; denied BOOLEAN;
BEGIN
  FOREACH statement IN ARRAY ARRAY[
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date) VALUES (''a1760000-0000-0000-0000-000000000002'', ''SYNTH.NS'', ''1month'', ''LSTM'', 1, 1, 0, now())',
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date) VALUES (NULL, ''SYNTH.NS'', ''1month'', ''LSTM'', 1, 1, 0, now())',
    'UPDATE public.prediction_history SET status = ''expired''',
    'UPDATE public.prediction_history SET actual_price = 1 WHERE id = ''a1760000-0000-0000-0000-000000000021''',
    'DELETE FROM public.prediction_history WHERE id = ''a1760000-0000-0000-0000-000000000021''',
    'TRUNCATE public.prediction_history'
  ] LOOP
    denied := false;
    BEGIN
      EXECUTE statement;
    EXCEPTION WHEN insufficient_privilege THEN denied := true;
    END;
    ASSERT denied, format('authenticated clients may only append their own history: %s', statement);
  END LOOP;

  -- The /api/predict route saves history through the caller's own session.
  INSERT INTO public.prediction_history
    (id, user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date)
  VALUES ('a1760000-0000-0000-0000-000000000023', 'a1760000-0000-0000-0000-000000000001',
    'SYNTH.NS', '1month', 'LSTM', 100, 103, 50, now());
  ASSERT (SELECT count(*) FROM public.prediction_history) = 2,
    'the user must read both own rows and no other account''s history';
END;
$$;

-- The admin overview counts every row through its existing SELECT policy.
RESET ROLE;
UPDATE public.users SET role = 'admin' WHERE id = 'a1760000-0000-0000-0000-000000000002';
SELECT set_config('request.jwt.claim.sub', 'a1760000-0000-0000-0000-000000000002', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.prediction_history) = 3, 'admin read access must be unchanged';
END;
$$;

RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.id) FROM public.prediction_history h
          WHERE h.id <> 'a1760000-0000-0000-0000-000000000023')
    = (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM seeded_history s),
    'client roles must not change existing prediction history';
END;
$$;
ROLLBACK;
