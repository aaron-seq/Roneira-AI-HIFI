-- Run as database owner after all migrations on a disposable database (#224).
-- Each holding change and watchlist insert/delete must append exactly one
-- trigger-generated audit row; clients no longer report these events. A watchlist
-- UPDATE appends none. Every fixture is rolled back.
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

  -- The watchlist audit trigger has no UPDATE case: the client's PRICE_ALERT report is the one row.
  UPDATE public.watchlist SET alert_price = 12 WHERE id = watched;
  ASSERT (SELECT count(*) FROM public.audit_log) = expected,
    'a watchlist update must not append a trigger row beside the client PRICE_ALERT';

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
