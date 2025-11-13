-- Create product_launches table for CRM
CREATE TABLE IF NOT EXISTS public.product_launches (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  url TEXT NOT NULL,
  launch_date DATE NOT NULL,
  fetched_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_product_launches_launch_date ON public.product_launches(launch_date DESC);
CREATE INDEX IF NOT EXISTS idx_product_launches_name ON public.product_launches(name);
CREATE INDEX IF NOT EXISTS idx_product_launches_created_at ON public.product_launches(created_at DESC);

-- Create unique constraint to prevent duplicate products on same launch date
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_launches_unique ON public.product_launches(name, launch_date);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.product_launches;