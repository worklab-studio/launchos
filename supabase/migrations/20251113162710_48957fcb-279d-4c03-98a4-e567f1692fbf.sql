-- Enable RLS on product_launches table
ALTER TABLE public.product_launches ENABLE ROW LEVEL SECURITY;

-- Allow everyone to read product launches (public Product Hunt data)
CREATE POLICY "Anyone can view product launches"
ON public.product_launches
FOR SELECT
USING (true);

-- Allow anyone to insert product launches (from edge function)
CREATE POLICY "Anyone can insert product launches"
ON public.product_launches
FOR INSERT
WITH CHECK (true);

-- Optionally allow updates and deletes (for CRM management)
CREATE POLICY "Anyone can update product launches"
ON public.product_launches
FOR UPDATE
USING (true);

CREATE POLICY "Anyone can delete product launches"
ON public.product_launches
FOR DELETE
USING (true);