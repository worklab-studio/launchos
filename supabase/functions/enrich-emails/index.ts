import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface Params { product_id: string; url?: string; domain?: string; company_name?: string }

function extractDomain(u?: string): string | null {
  try { if (!u) return null; const x = new URL(u); return x.hostname.replace(/^www\./,''); } catch { return null; }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const body: Params = await req.json();
    const productId = body.product_id;
    if (!productId) throw new Error('product_id required');
    const domain = body.domain || extractDomain(body.url);
    if (!domain) throw new Error('domain or url required');

    const apolloKey = Deno.env.get('APOLLO_API_KEY');
    if (!apolloKey) throw new Error('Missing APOLLO_API_KEY');

    const base = Deno.env.get('APOLLO_API_BASE') || 'https://api.apollo.io/v1';

    const ROLE_KEYWORDS = [
      'founder','co-founder','cofounder','owner','managing director','director',
      'cxo','chief','chief executive officer','chief technology officer','chief product officer','chief financial officer','chief operating officer',
      'ceo','cto','cpo','cfo','coo','president','vp','vice president','head'
    ];
    const normalize = (s?: string) => (s || '').toLowerCase();
    const isQualified = (c: any) => {
      const t = normalize(c?.title);
      const s = normalize(c?.seniority);
      return ROLE_KEYWORDS.some(k => t.includes(k) || s.includes(k));
    };
    let selectedEmail: string | null = null;

    // Try up to 3 pages by domain
    for (let page = 1; page <= 3; page++) {
      const payload = { q_organization_domains: [domain], page, per_page: 25, api_key: apolloKey };
      const res = await fetch(`${base}/contacts/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': apolloKey },
        body: JSON.stringify(payload),
      });
      if (!res.ok) break;
      const json = await res.json();
      const contacts = json.contacts || [];
      for (const c of contacts) {
        if (isQualified(c) && c?.email && typeof c.email === 'string') { selectedEmail = c.email; break; }
      }
      if (selectedEmail || !contacts || contacts.length < 25) break;
    }

    // Fallback by company name if provided and no emails yet
    if (!selectedEmail && body.company_name) {
      for (let page = 1; page <= 2; page++) {
        const payload = { q_organization_name: body.company_name, page, per_page: 25, api_key: apolloKey } as any;
        const res = await fetch(`${base}/contacts/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apolloKey },
          body: JSON.stringify(payload),
        });
        if (!res.ok) break;
        const json = await res.json();
        const contacts = json.contacts || [];
        for (const c of contacts) {
          if (isQualified(c) && c?.email && typeof c.email === 'string') { selectedEmail = c.email; break; }
        }
        if (selectedEmail || !contacts || contacts.length < 25) break;
      }
    }

    const emails = selectedEmail ? [selectedEmail] : [];

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!;
    const sb = createClient(supabaseUrl, serviceRoleKey);

    if (emails.length > 0) {
      const { error } = await sb.from('product_launches').update({ emails }).eq('id', productId);
      if (error) return new Response(JSON.stringify({ count: emails.length, domain, error: 'db_update_failed', detail: error.message }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({ count: emails.length, domain, company_name: body.company_name || null }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as any).message || 'Unknown error' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});