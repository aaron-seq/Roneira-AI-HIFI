-- Prediction history is written only by the authenticated /api/predict route,
-- through the caller's own session (#202). No client role updates or deletes it.
DROP POLICY IF EXISTS "System can insert prediction history" ON public.prediction_history;
DROP POLICY IF EXISTS "System can update prediction history" ON public.prediction_history;

-- A user may append a pending forecast for themselves, for a future target date.
CREATE POLICY "Users can insert own prediction history"
  ON public.prediction_history FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND target_date > now());

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.prediction_history FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.prediction_history FROM authenticated;
-- Only the columns the route writes. id, status, resolved_at, actual_price and
-- created_at keep their defaults, so a client cannot forge an outcome or backdate.
GRANT INSERT (user_id, ticker, timeframe, model_used, current_price_at_prediction,
  predicted_price, confidence_score, technical_signal, target_date, prediction_payload)
  ON public.prediction_history TO authenticated;

-- Trust limit: forecast values in a user-inserted row are still self-reported
-- through the Data API, and rows written before this migration are unverified.
-- Neither is prospective evidence under #183 without server-only issuance.
-- SELECT grants and read policies (including the admin count) are unchanged.
-- Account deletion is unaffected: the ON DELETE SET NULL action on
-- prediction_history.user_id runs as the table owner, not as a client role.
