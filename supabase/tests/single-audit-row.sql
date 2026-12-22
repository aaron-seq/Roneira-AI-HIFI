-- Run as database owner after all migrations on a disposable database (#224, #238).
-- Each holding change, watchlist insert/delete and alert_price change must append
-- exactly one trigger-generated audit row; clients no longer report these events.
-- Any other watchlist UPDATE appends none. Every fixture is rolled back.
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a8444444-4444-4444-4444-444444444444', 'single-audit@example.test', '{"username":"single_audit_test"}');

DO $$
DECLARE
  account CONSTANT UUID := 'a8444444-4444-4444-4444-444444444444';
  holding CONSTANT UUID := 'c8444444-4444-4444-4444-444444444444';
  watched CONSTANT UUID := 'd8444444-4444-4444-4444-444444444444';
  expected BIGINT := (SELECT count(*) FROM public.audit_log);
BEGIN
  INSERT INTO public.portfolio_holdings
    (id, user_id, ticker, company_name, exchange, quantity, avg_buy_price)
  VALUES (holding, account, 'TEST.NS', 'Synthetic audit test', 'NSE', 1, 100);
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a holding insert must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = holding AND user_id = account AND action_type = 'ADD_STOCK') = 1,
    'the holding insert row must be ADD_STOCK';

  UPDATE public.portfolio_holdings SET quantity = 2 WHERE id = holding;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a holding update must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = holding AND user_id = account AND action_type = 'EDIT_HOLDING') = 1,
    'the holding update row must be EDIT_HOLDING';

  DELETE FROM public.portfolio_holdings WHERE id = holding;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a holding delete must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = holding AND user_id = account AND action_type = 'DELETE_HOLDING') = 1,
    'the holding delete row must be DELETE_HOLDING';

  INSERT INTO public.watchlist (id, user_id, ticker, exchange)
  VALUES (watched, account, 'TEST.NS', 'NSE');
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a watchlist insert must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = watched AND user_id = account AND action_type = 'ADD_WATCHLIST') = 1,
    'the watchlist insert row must be ADD_WATCHLIST';

  UPDATE public.watchlist SET notes = 'unrelated' WHERE id = watched;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a watchlist update of another column must not append an audit row';

  -- Set an alert with the app's own statement and role: clients cannot insert
  -- into audit_log (014), so the row also proves the trigger runs as its owner.
  PERFORM set_config('request.jwt.claim.sub', account::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.watchlist SET alert_price = 12, alert_triggered_at = NULL WHERE id = watched;
  RESET ROLE;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'setting an alert must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = watched AND user_id = account AND action_type = 'PRICE_ALERT' AND entity_type = 'watchlist'
      AND old_values = '{"alert_price": null}' AND new_values = '{"ticker": "TEST.NS", "alert_price": 12}') = 1,
    'the set row must be PRICE_ALERT with the old level, the ticker and the new level';

  UPDATE public.watchlist SET alert_price = 15 WHERE id = watched;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'changing an alert must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = watched AND user_id = account AND action_type = 'PRICE_ALERT' AND entity_type = 'watchlist'
      AND old_values = '{"alert_price": 12}' AND new_values = '{"ticker": "TEST.NS", "alert_price": 15}') = 1,
    'the change row must be PRICE_ALERT with both levels';

  ASSERT public.deliver_price_alert(watched, 15,
    (SELECT alert_revision FROM public.watchlist WHERE id = watched),
    (now() AT TIME ZONE 'Asia/Kolkata')::date), 'the armed alert must deliver';
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'delivering an alert must not append an audit row';

  UPDATE public.watchlist SET alert_price = 15, alert_triggered_at = NULL WHERE id = watched;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'writing the same alert_price again must not append an audit row';

  UPDATE public.watchlist SET alert_price = NULL, alert_triggered_at = NULL WHERE id = watched;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'clearing an alert must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = watched AND user_id = account AND action_type = 'PRICE_ALERT' AND entity_type = 'watchlist'
      AND old_values = '{"alert_price": 15}' AND new_values = '{"ticker": "TEST.NS", "alert_price": null}') = 1,
    'the clear row must be PRICE_ALERT with a null new level';

  ASSERT NOT has_function_privilege('authenticated', 'public.log_watchlist_change()', 'EXECUTE'),
    'replacing the trigger function must not make it callable by clients';

  DELETE FROM public.watchlist WHERE id = watched;
  expected := expected + 1;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a watchlist delete must append exactly one audit row';
  ASSERT (SELECT count(*) FROM public.audit_log
    WHERE entity_id = watched AND user_id = account AND action_type = 'REMOVE_WATCHLIST') = 1,
    'the watchlist delete row must be REMOVE_WATCHLIST';
END;
$$;

ROLLBACK;
