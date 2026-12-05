-- Prediction history is written only by the authenticated /api/predict route,
-- through the caller's own session (#202). Nothing updates or deletes it.
DROP POLICY IF EXISTS "System can insert prediction history" ON public.prediction_history;
DROP POLICY IF EXISTS "System can update prediction history" ON public.prediction_history;

CREATE POLICY "Users can insert own prediction history"
  ON public.prediction_history FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.prediction_history FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.prediction_history FROM authenticated;

-- SELECT grants and read policies (including the admin count) are unchanged.
-- Account deletion is unaffected: the ON DELETE SET NULL action on
-- prediction_history.user_id runs as the table owner, not as a client role.
