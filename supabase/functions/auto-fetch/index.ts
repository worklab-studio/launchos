import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface FetchParams {
  date?: string;
  days?: number;
  limit?: number;
}

interface Post {
  name: string;
  tagline: string;
  website: string | null;
  productLinks: Array<{ type: string; url: string }>;
}

const GRAPHQL_URL = "https://api.producthunt.com/v2/api/graphql";
const OAUTH_URL = "https://api.producthunt.com/v2/oauth/token";

async function getAccessToken(apiKey: string, apiSecret: string): Promise<string> {
  const response = await fetch(OAUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: apiKey, client_secret: apiSecret, grant_type: "client_credentials" }),
  });
  if (!response.ok) throw new Error(await response.text());
  const data = await response.json();
  return data.access_token;
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

function cleanUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    urlObj.searchParams.delete('ref');
    ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(p=>urlObj.searchParams.delete(p));
    let cleaned = `${urlObj.protocol}//${urlObj.hostname}${urlObj.pathname}`;
    const searchParams = urlObj.searchParams.toString();
    if (searchParams) cleaned += `?${searchParams}`;
    return cleaned.replace(/\/$/, '');
  } catch { return url; }
}

const LINK_TYPE_PRIORITY: Record<string, number> = { 'Website': 1, 'Demo': 2, 'App Store': 3, 'Play Store': 4 };

function collectCandidateUrls(post: Post): string[] {
  const candidates: string[] = []; const seen = new Set<string>();
  if (post.website) { const cleaned = cleanUrl(post.website.trim()); const n = cleaned.toLowerCase(); if (!n.includes('producthunt.com') && !seen.has(n)) { candidates.push(cleaned); seen.add(n); } }
  const sortedLinks = [...post.productLinks].sort((a,b)=> (LINK_TYPE_PRIORITY[a.type]||999) - (LINK_TYPE_PRIORITY[b.type]||999));
  for (const link of sortedLinks) { if (link.url) { const cleaned = cleanUrl(link.url.trim()); const n = cleaned.toLowerCase(); if (!seen.has(n)) { candidates.push(cleaned); seen.add(n); } } }
  return candidates;
}

async function resolveProductHuntRedirect(url: string): Promise<string | null> {
  try {
    const controller = new AbortController(); const timeoutId = setTimeout(()=>controller.abort(), 3000);
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: controller.signal });
      clearTimeout(timeoutId);
      const location = res.headers.get('location');
      if (location) { const cleaned = cleanUrl(location); if (!cleaned.toLowerCase().includes('producthunt.com')) return cleaned; }
    } catch {
      const getTimeoutId = setTimeout(()=>controller.abort(), 3000);
      try {
        const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal });
        clearTimeout(getTimeoutId);
        const location = res.headers.get('location');
        if (location) { const cleaned = cleanUrl(location); if (!cleaned.toLowerCase().includes('producthunt.com')) return cleaned; }
      } catch {}
    }
    return null;
  } catch { return null; }
}

async function resolveCandidateUrl(url: string): Promise<string | null> {
  try {
    const urlObj = new URL(url);
    if (!urlObj.hostname.includes('producthunt.com')) return url;
    if (urlObj.pathname.startsWith('/r/') || urlObj.pathname.startsWith('/posts/')) return await resolveProductHuntRedirect(url);
    return null;
  } catch { return null; }
}

async function fetchPostsForDay(accessToken: string, date: Date, limit: number): Promise<Post[]> {
  const dateStr = date.toISOString().split('T')[0];
  const query = `
    query Posts($date: Date!, $limit: Int) {
      posts(order: RANKING, postedAfter: $date, postedBefore: $date, limit: $limit) {
        edges { node { name tagline website productLinks { type url } } }
      }
    }
  `;

  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ query, variables: { date: dateStr, limit } }),
  });
  if (!res.ok) throw new Error(await res.text());
  const json = await res.json();
  const edges = json.data?.posts?.edges || [];
  return edges.map((e: any) => e.node);
}

async function getFinalUrl(post: Post): Promise<string | null> {
  const candidates = collectCandidateUrls(post);
  for (const candidate of candidates) {
    const resolved = await resolveCandidateUrl(candidate);
    if (resolved) return resolved;
    await sleep(200);
  }
  return null;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const apiKey = Deno.env.get('PRODUCTHUNT_API_KEY');
    const apiSecret = Deno.env.get('PRODUCTHUNT_API_SECRET');
    if (!apiKey || !apiSecret) throw new Error('Missing Product Hunt credentials');
    const accessToken = await getAccessToken(apiKey, apiSecret);

    const params: FetchParams = await req.json().catch(()=>({}));
    const inputDate = params.date || new Date().toISOString().split('T')[0];
    const days = params.days ?? 1;
    const limit = params.limit ?? 200;

    const [year, month, day] = inputDate.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

    const seenUrls = new Set<string>();
    const results: Array<{ name: string; description: string; url: string; launch_date: string }> = [];

    for (let i = 0; i < days; i++) {
      const currentDate = new Date(startDate); currentDate.setUTCDate(currentDate.getUTCDate() - i);
      const posts = await fetchPostsForDay(accessToken, currentDate, limit);
      const batchSize = 10;
      for (let j = 0; j < posts.length; j += batchSize) {
        const batch = posts.slice(j, Math.min(j + batchSize, posts.length));
        const resolvedBatch = await Promise.all(
          batch.map(async (post) => {
            const finalUrl = await getFinalUrl(post);
            if (!finalUrl) return null;
            const n = finalUrl.toLowerCase(); if (seenUrls.has(n)) return null; seenUrls.add(n);
            return { name: post.name.trim(), description: post.tagline.trim(), url: finalUrl, launch_date: currentDate.toISOString().split('T')[0] };
          })
        );
        for (const r of resolvedBatch) if (r) results.push(r);
      }
      await sleep(500);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const sb = createClient(supabaseUrl, supabaseAnonKey);

    if (results.length > 0) {
      const { error } = await sb
        .from('product_launches')
        .upsert(results, { onConflict: 'name,launch_date', ignoreDuplicates: true });
      if (error) throw error;
    }

    return new Response(JSON.stringify({ count: results.length }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as any).message || 'Unknown error' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});