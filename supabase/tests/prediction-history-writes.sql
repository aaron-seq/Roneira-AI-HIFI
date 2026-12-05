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
    -- Forged outcomes and timing on the caller's own row.
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date, status, actual_price, resolved_at) VALUES (''a1760000-0000-0000-0000-000000000001'', ''SYNTH.NS'', ''1month'', ''LSTM'', 100, 110, 50, now() + interval ''1 day'', ''resolved'', 110, now())',
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date, created_at) VALUES (''a1760000-0000-0000-0000-000000000001'', ''SYNTH.NS'', ''1month'', ''LSTM'', 100, 110, 50, now() + interval ''1 day'', now() - interval ''1 year'')',
    'INSERT INTO public.prediction_history (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price, confidence_score, target_date) VALUES (''a1760000-0000-0000-0000-000000000001'', ''SYNTH.NS'', ''1month'', ''LSTM'', 100, 110, 50, now() - interval ''1 day'')',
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

  -- The /api/predict route saves history through the caller's own session,
  -- with exactly these columns; the rest take their server defaults.
  INSERT INTO public.prediction_history
    (user_id, ticker, timeframe, model_used, current_price_at_prediction, predicted_price,
     confidence_score, technical_signal, target_date, prediction_payload)
  VALUES ('a1760000-0000-0000-0000-000000000001', 'SYNTH.NS', '1month', 'LSTM', 100, 103,
    50, 'HOLD', now() + interval '30 days', '{}'::jsonb);
  ASSERT (SELECT count(*) FROM public.prediction_history) = 2,
    'the user must read both own rows and no other account''s history';
END;
$$;

RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT status = 'pending' AND resolved_at IS NULL AND actual_price IS NULL
                 AND created_at >= now() - interval '1 minute'
          FROM public.prediction_history WHERE predicted_price = 103),
    'a user-inserted row must start pending, unresolved and stamped by the server';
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
          WHERE h.predicted_price <> 103)
    = (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM seeded_history s),
    'client roles must not change existing prediction history';
END;
$$;
ROLLBACK;
