CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY,
  auto_fetch BOOLEAN NOT NULL DEFAULT true,
  cron_schedule TEXT,
  report_email TEXT,
  daily_email BOOLEAN NOT NULL DEFAULT true,
  report_offset_minutes INTEGER NOT NULL DEFAULT 20,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view settings"
ON public.app_settings
FOR SELECT
USING (true);

CREATE POLICY "Anyone can upsert settings"
ON public.app_settings
FOR INSERT
WITH CHECK (true);

CREATE POLICY "Anyone can update settings"
ON public.app_settings
FOR UPDATE
USING (true);