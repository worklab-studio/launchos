import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encode as base64Encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface Params { date?: string }

function toCSV(rows: Array<{ name: string; url: string; launch_date: string; emails?: string[] | null }>): string {
  const headers = ['Product name','URL of product','Launch Date','Emails'];
  const escape = (s: string) => (s.includes(',') || s.includes('"') || s.includes('\n')) ? `"${s.replace(/"/g,'""')}"` : s;
  const lines = rows.map(r => {
    const emailsJoined = (r.emails || []).join(';');
    return [escape(r.name), escape(r.url), escape(r.launch_date), escape(emailsJoined)].join(',');
  });
  return [headers.join(','), ...lines].join('\n');
}

async function sendEmail(to: string, subject: string, csvContent: string, dateStr: string, from: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new Error('Missing RESEND_API_KEY');
  const encoded = base64Encode(new TextEncoder().encode('\uFEFF' + csvContent));

  const attempt = async (sender: string) =>
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from: sender,
        to: [to],
        subject,
        html: `<p>Attached is the Product Hunt report for ${dateStr}.</p>`,
        attachments: [{ filename: `producthunt-${dateStr}.csv`, content: encoded }],
      }),
    });

  let res = await attempt(from);
  if (!res.ok) {
    const text = await res.text();
    if (text.toLowerCase().includes('domain') && text.toLowerCase().includes('verify')) {
      res = await attempt('onboarding@resend.dev');
      if (!res.ok) throw new Error(await res.text());
      return await res.json();
    }
    throw new Error(text);
  }
  return await res.json();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const params: Params = await req.json().catch(()=>({}));
    const dateStr = params.date || new Date().toISOString().split('T')[0];
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const sb = createClient(supabaseUrl, supabaseAnonKey);

    const { data, error } = await sb
      .from('product_launches')
      .select('name,url,launch_date,emails')
      .eq('launch_date', dateStr)
      .order('name');
    if (error) throw error;
    const rows = (data || []).map((r: any) => ({ name: r.name, url: r.url, launch_date: r.launch_date, emails: r.emails }));

    const csv = toCSV(rows);
    let recipient = Deno.env.get('REPORT_EMAIL_TO') || null;
    if (!recipient) {
      const { data: settings } = await sb.from('app_settings').select('report_email').eq('id','default').maybeSingle();
      recipient = (settings as any)?.report_email || null;
    }
    const from = Deno.env.get('REPORT_EMAIL_FROM') || 'reports@producthunt-crm.local';
    let useOnboarding = false;
    try {
      const { data: settingsFlag } = await sb.from('app_settings').select('use_onboarding_sender').eq('id','default').maybeSingle();
      useOnboarding = !!(settingsFlag as any)?.use_onboarding_sender;
    } catch {}
    if (!recipient) {
      return new Response(JSON.stringify({ sent: false, error: 'recipient_missing', message: 'No recipient configured. Set REPORT_EMAIL_TO or app_settings.report_email.' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const sender = useOnboarding ? 'onboarding@resend.dev' : from;
    const sendResult = await sendEmail(recipient, `Product Hunt Report - ${dateStr}`, csv, dateStr, sender);
    await sb.from('email_logs').insert({ date: dateStr, recipient, status: 'sent' });
    return new Response(JSON.stringify({ sent: true, count: rows.length, resend_id: sendResult?.id || null, status: sendResult?.status || 'queued' }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ sent: false, error: (e as any).message || 'Unknown error' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});