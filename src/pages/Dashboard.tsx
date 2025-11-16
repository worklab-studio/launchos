import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { StatsCard } from "@/components/dashboard/StatsCard";
import { LaunchesChart } from "@/components/dashboard/LaunchesChart";
import { Database, Calendar, TrendingUp, Download, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { format, subDays, eachDayOfInterval } from "date-fns";

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({
    totalProducts: 0,
    thisMonth: 0,
    dataSent: 0,
    averageDay: 0,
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

        // Data sent (total emails)
        const { count: dataSent } = await supabase
          .from("email_logs")
          .select("*", { count: "exact", head: true });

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

        const averageDay = Math.round(
          (chartData.reduce((sum, d) => sum + d.count, 0) || 0) / (chartData.length || 1)
        );

        setStats({
          totalProducts: totalProducts || 0,
          thisMonth: thisMonth || 0,
          dataSent: dataSent || 0,
          averageDay,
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
          Scraper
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
          title="Data Sent"
          value={stats.dataSent}
          description="Total emails sent"
          icon={Mail}
        />
        <StatsCard
          title="Average/Day"
          value={stats.averageDay}
          description="Based on recent period"
          icon={TrendingUp}
        />
      </div>

      <LaunchesChart data={stats.chartData} />
    </div>
  );
}
