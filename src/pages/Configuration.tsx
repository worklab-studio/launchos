import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

type Settings = {
  id: string;
  auto_fetch: boolean;
  cron_schedule: string | null;
  report_email: string | null;
  daily_email: boolean;
  report_offset_minutes: number;
  use_onboarding_sender?: boolean;
};

export default function Configuration() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);

  const cronToTime = (cron: string | null): string => {
    if (!cron) return "09:00";
    const parts = cron.split(" ");
    const m = parts[0];
    const h = parts[1];
    const mm = String(parseInt(m || "0")).padStart(2, "0");
    const hh = String(parseInt(h || "9")).padStart(2, "0");
    return `${hh}:${mm}`;
  };

  const timeToCron = (time: string): string => {
    const [hh, mm] = time.split(":");
    const h = String(parseInt(hh || "9"));
    const m = String(parseInt(mm || "0"));
    return `${m} ${h} * * *`;
  };

  const addMinutesToTime = (time: string, minutes: number): string => {
    const [hh, mm] = time.split(":").map((t) => parseInt(t));
    const date = new Date();
    date.setHours(hh || 0, mm || 0, 0, 0);
    date.setMinutes(date.getMinutes() + minutes);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const nextRunFromCron = useMemo(() => {
    if (!settings?.cron_schedule) return null;
    try {
      const parts = settings.cron_schedule.split(" ");
      const m = parseInt(parts[0] || "0");
      const h = parseInt(parts[1] || "9");
      const now = new Date();
      const next = new Date();
      next.setHours(h, m, 0, 0);
      if (next.getTime() <= now.getTime()) {
        next.setDate(next.getDate() + 1);
      }
      return next;
    } catch {
      return null;
    }
  }, [settings?.cron_schedule]);

  const nextRunLabel = useMemo(() => {
    if (!nextRunFromCron) return "—";
    const d = nextRunFromCron;
    const pad = (n: number) => String(n).padStart(2, "0");
    const y = d.getFullYear();
    const mo = pad(d.getMonth() + 1);
    const da = pad(d.getDate());
    const hh = pad(d.getHours());
    const mm = pad(d.getMinutes());
    return `${y}-${mo}-${da} ${hh}:${mm}`;
  }, [nextRunFromCron]);

  const emailTime = useMemo(() => {
    const base = cronToTime(settings?.cron_schedule || "09:00");
    const offset = settings?.report_offset_minutes ?? 20;
    return addMinutesToTime(base, offset);
  }, [settings?.cron_schedule, settings?.report_offset_minutes]);

  const nextEmailRunLabel = useMemo(() => {
    const base = cronToTime(settings?.cron_schedule || "09:00");
    const offset = settings?.report_offset_minutes ?? 20;
    try {
      const parts = timeToCron(base).split(" ");
      const m = parseInt(parts[0] || "0");
      const h = parseInt(parts[1] || "9");
      const now = new Date();
      const next = new Date();
      next.setHours(h, m, 0, 0);
      next.setMinutes(next.getMinutes() + offset);
      if (next.getTime() <= now.getTime()) {
        next.setDate(next.getDate() + 1);
      }
      const pad = (n: number) => String(n).padStart(2, "0");
      const y = next.getFullYear();
      const mo = pad(next.getMonth() + 1);
      const da = pad(next.getDate());
      const hh = pad(next.getHours());
      const mm = pad(next.getMinutes());
      return `${y}-${mo}-${da} ${hh}:${mm}`;
    } catch {
      return "—";
    }
  }, [settings?.cron_schedule, settings?.report_offset_minutes]);

  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase.from("app_settings").select("*").eq("id", "default").maybeSingle();
      if (error) {
        console.error(error);
      }
      setSettings(
        data || {
          id: "default",
          auto_fetch: true,
          cron_schedule: "0 9 * * *",
          report_email: "",
          daily_email: true,
          report_offset_minutes: 20,
          use_onboarding_sender: false,
        }
      );
      setLoading(false);
    };
    load();
  }, []);

  const save = async () => {
    if (!settings) return;
    const { error } = await supabase.from("app_settings").upsert(settings, { onConflict: "id" });
    if (error) {
      toast({ title: "Error", description: "Failed to save settings", variant: "destructive" });
    } else {
      toast({ title: "Saved", description: "Configuration updated" });
    }
  };

  const runNow = async () => {
    try {
      const date = new Date().toISOString().split("T")[0];
      const { data, error } = await supabase.functions.invoke("auto-fetch", { body: { date, days: 1, limit: 200 } });
      if (error) throw error;
      toast({ title: "Fetched", description: `Imported ${data.count || 0} products for ${date}` });
    } catch (e: any) {
      toast({ title: "Error", description: e.message || "Failed to run fetch", variant: "destructive" });
    }
  };

  const sendReportNow = async () => {
    try {
      const date = new Date().toISOString().split("T")[0];
      const { data, error } = await supabase.functions.invoke("daily-report", { body: { date } });
      if (error) throw error;
      if ((data as any)?.sent) {
        toast({ title: "Report sent", description: `Email sent for ${date}` });
      } else {
        const msg = (data as any)?.message || (data as any)?.error || "Failed to send report";
        toast({ title: "Error", description: msg, variant: "destructive" });
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message || "Failed to send report", variant: "destructive" });
    }
  };

  if (loading || !settings) return null;

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Configuration</h1>
        <p className="text-muted-foreground mt-1">Automations and reporting</p>
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Automation</CardTitle>
          <CardDescription>Automatically fetch Product Hunt data</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="auto_fetch">Enable Auto-Fetch</Label>
            <Switch
              id="auto_fetch"
              checked={settings.auto_fetch}
              onCheckedChange={(v) => setSettings({ ...settings, auto_fetch: !!v })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="offset">Email Offset (minutes)</Label>
              <Input
                id="offset"
                type="number"
                min={0}
                value={settings.report_offset_minutes}
                onChange={(e) => setSettings({ ...settings, report_offset_minutes: parseInt(e.target.value || "20") })}
              />
            </div>
            <div className="space-y-2">
              <Label>Email Time</Label>
              <div className="text-sm text-muted-foreground border rounded-md h-10 px-3 flex items-center">
                {emailTime}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Next email (local time)</Label>
              <div className="text-sm text-muted-foreground border rounded-md h-10 px-3 flex items-center">
                {nextEmailRunLabel}
              </div>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="time">Daily Time</Label>
              <Input
                id="time"
                type="time"
                value={cronToTime(settings.cron_schedule)}
                onChange={(e) => setSettings({ ...settings, cron_schedule: timeToCron(e.target.value) })}
              />
            </div>
            <div className="space-y-2">
              <Label>Next run (local time)</Label>
              <div className="text-sm text-muted-foreground border rounded-md h-10 px-3 flex items-center">
                {nextRunLabel}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={save}>Save</Button>
            <Button variant="outline" onClick={runNow}>Run Fetch Now</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Email Reports</CardTitle>
          <CardDescription>Send daily report via email with CSV</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="daily_email">Enable Daily Email</Label>
            <Switch
              id="daily_email"
              checked={settings.daily_email}
              onCheckedChange={(v) => setSettings({ ...settings, daily_email: !!v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="onboarding_sender">Use Resend onboarding sender</Label>
            <Switch
              id="onboarding_sender"
              checked={!!settings.use_onboarding_sender}
              onCheckedChange={(v) => setSettings({ ...settings, use_onboarding_sender: !!v })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Recipient Email</Label>
            <Input
              id="email"
              placeholder="you@example.com"
              value={settings.report_email || ""}
              onChange={(e) => setSettings({ ...settings, report_email: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={save}>Save</Button>
            <Button variant="outline" onClick={sendReportNow}>Send Today’s Report</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}