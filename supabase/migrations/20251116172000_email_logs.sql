CREATE TABLE IF NOT EXISTS public.email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  recipient TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view email logs"
ON public.email_logs
FOR SELECT
USING (true);

CREATE POLICY "Anyone can insert email logs"
ON public.email_logs
FOR INSERT
WITH CHECK (true);