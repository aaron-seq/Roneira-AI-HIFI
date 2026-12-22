-- Record price-alert changes in the same transaction that makes them (#238).
-- The client used to post PRICE_ALERT after its UPDATE, so a failed post lost the
-- event and a signed-in client could report a change that never happened.
-- Apply before deploying the web app that stops posting PRICE_ALERT.

-- 015's function plus the UPDATE branch, which keeps the payload the client posted.
CREATE OR REPLACE FUNCTION public.log_watchlist_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE live_user_id pg_catalog.uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_log (user_id, action_type, entity_type, entity_id, new_values)
    VALUES (NEW.user_id, 'ADD_WATCHLIST', 'watchlist', NEW.id, pg_catalog.to_jsonb(NEW));
  ELSIF TG_OP = 'UPDATE' THEN
    -- Re-arming an alert writes the same alert_price again; that is not a change.
    IF NEW.alert_price IS DISTINCT FROM OLD.alert_price THEN
      INSERT INTO public.audit_log (user_id, action_type, entity_type, entity_id, old_values, new_values)
      VALUES (NEW.user_id, 'PRICE_ALERT', 'watchlist', NEW.id,
        pg_catalog.jsonb_build_object('alert_price', OLD.alert_price),
        pg_catalog.jsonb_build_object('ticker', NEW.ticker, 'alert_price', NEW.alert_price));
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT id INTO live_user_id FROM public.users WHERE id = OLD.user_id FOR KEY SHARE;
    INSERT INTO public.audit_log (user_id, action_type, entity_type, entity_id, old_values)
    VALUES (live_user_id, 'REMOVE_WATCHLIST', 'watchlist', OLD.id, pg_catalog.to_jsonb(OLD));
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- deliver_price_alert sets only alert_triggered_at, so it does not fire this trigger.
CREATE OR REPLACE TRIGGER log_watchlist_changes
  AFTER INSERT OR DELETE OR UPDATE OF alert_price ON public.watchlist
  FOR EACH ROW EXECUTE FUNCTION public.log_watchlist_change();

REVOKE EXECUTE ON FUNCTION public.log_watchlist_change()
  FROM PUBLIC, anon, authenticated, service_role;
