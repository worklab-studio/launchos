ALTER TABLE public.app_settings
ADD COLUMN IF NOT EXISTS use_onboarding_sender BOOLEAN NOT NULL DEFAULT false;