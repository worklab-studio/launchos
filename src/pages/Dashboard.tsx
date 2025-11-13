import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { StatsCard } from "@/components/dashboard/StatsCard";
import { LaunchesChart } from "@/components/dashboard/LaunchesChart";
import { Database, Calendar, TrendingUp, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { format, subDays, eachDayOfInterval } from "date-fns";

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({
    totalProducts: 0,
    thisMonth: 0,
    lastFetch: "Never",
    chartData: [] as Array<{ date: string; count: number }>,
  });

  useEffect(() => {
    const fetchStats = async () => {
      try {
        // Total products
        const { count: totalProducts } = await supabase
          .from("product_launches")
          .select("*", { count: "exact", head: true });

        // This month
        const startOfMonth = format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), "yyyy-MM-dd");
        const { count: thisMonth } = await supabase
          .from("product_launches")
          .select("*", { count: "exact", head: true })
          .gte("launch_date", startOfMonth);

        // Last fetch
        const { data: lastFetchData } = await supabase
          .from("product_launches")
          .select("fetched_at")
          .order("fetched_at", { ascending: false })
          .limit(1)
          .single();

        // Chart data - last 14 days
        const days = eachDayOfInterval({
          start: subDays(new Date(), 13),
          end: new Date(),
        });

        const chartData = await Promise.all(
          days.map(async (day) => {
            const dateStr = format(day, "yyyy-MM-dd");
            const { count } = await supabase
              .from("product_launches")
              .select("*", { count: "exact", head: true })
              .eq("launch_date", dateStr);

            return {
              date: format(day, "MMM dd"),
              count: count || 0,
            };
          })
        );

        setStats({
          totalProducts: totalProducts || 0,
          thisMonth: thisMonth || 0,
          lastFetch: lastFetchData
            ? format(new Date(lastFetchData.fetched_at), "MMM dd, yyyy HH:mm")
            : "Never",
          chartData,
        });
      } catch (error) {
        console.error("Error fetching stats:", error);
      }
    };

    fetchStats();
  }, []);

  return (
    <div>
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Product Hunt Launch Tracker</p>
        </div>
        <Button onClick={() => navigate("/fetch")}>
          <Download className="h-4 w-4 mr-2" />
          Fetch Data
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <StatsCard
          title="Total Products"
          value={stats.totalProducts}
          description="All tracked products"
          icon={Database}
        />
        <StatsCard
          title="This Month"
          value={stats.thisMonth}
          description="Products launched this month"
          icon={Calendar}
        />
        <StatsCard
          title="Last Fetch"
          value={stats.lastFetch}
          description="Most recent data fetch"
          icon={TrendingUp}
        />
        <StatsCard
          title="Average/Day"
          value={Math.round(stats.totalProducts / 30)}
          description="Based on last 30 days"
          icon={TrendingUp}
        />
      </div>

      <LaunchesChart data={stats.chartData} />
    </div>
  );
}
