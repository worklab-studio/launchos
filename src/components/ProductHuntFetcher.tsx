import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Download, Calendar } from "lucide-react";

interface Post {
  name: string;
  description: string;
  url: string;
}

export function ProductHuntFetcher() {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [days, setDays] = useState(1);
  const [limit, setLimit] = useState(200);
  const [loading, setLoading] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]);
  const { toast } = useToast();

  const handleFetch = async () => {
    setLoading(true);
    setPosts([]);

    try {
      const { data, error } = await supabase.functions.invoke('fetch-producthunt', {
        body: { date, days, limit }
      });

      if (error) throw error;

      const fetchedPosts = data.posts || [];
      setPosts(fetchedPosts);

      // Save to database
      if (fetchedPosts.length > 0) {
        const productsToInsert = fetchedPosts.map((post: Post) => ({
          name: post.name,
          description: post.description,
          url: post.url,
          launch_date: date,
        }));

        const { error: insertError } = await supabase
          .from('product_launches')
          .upsert(productsToInsert, { onConflict: 'name,launch_date', ignoreDuplicates: true });

        if (insertError) {
          console.error('Error saving to database:', insertError);
        }
      }

      toast({
        title: "Success!",
        description: `Fetched ${fetchedPosts.length} posts and saved to database`,
      });
    } catch (error: any) {
      console.error('Error fetching posts:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to fetch posts",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadCSV = () => {
    if (posts.length === 0) {
      toast({
        title: "No data",
        description: "Fetch posts first before downloading CSV",
        variant: "destructive",
      });
      return;
    }

    // Escape CSV fields
    const escapeCSV = (field: string) => {
      if (field.includes(',') || field.includes('"') || field.includes('\n')) {
        return `"${field.replace(/"/g, '""')}"`;
      }
      return field;
    };

    // Build CSV content
    const headers = ['Product name', 'Description', 'URL of product'];
    const rows = posts.map(post => [
      escapeCSV(post.name),
      escapeCSV(post.description),
      escapeCSV(post.url)
    ]);
    
    // Debug logging
    console.log('CSV rows sample:', rows.slice(0, 3));
    console.log('Posts sample for CSV:', posts.slice(0, 3));

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n');

    // Create download
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    
    link.setAttribute('href', url);
    link.setAttribute('download', `producthunt-${date}.csv`);
    link.style.visibility = 'hidden';
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: "Downloaded!",
      description: `CSV file with ${posts.length} posts saved`,
    });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-secondary/20 p-6">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="text-center space-y-2 pt-8">
          <h1 className="text-4xl font-bold bg-[var(--gradient-primary)] bg-clip-text text-transparent">
            Product Hunt Exporter
          </h1>
          <p className="text-muted-foreground text-lg">
            Fetch and export Product Hunt posts to CSV
          </p>
        </header>

        <Card className="border-border/40 shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              Configuration
            </CardTitle>
            <CardDescription>
              Set your date range and limits for fetching Product Hunt posts
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-6 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="date">Date</Label>
                <Input
                  id="date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  max={new Date().toISOString().split('T')[0]}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="days">Days Back</Label>
                <Input
                  id="days"
                  type="number"
                  min="1"
                  max="30"
                  value={days}
                  onChange={(e) => setDays(parseInt(e.target.value) || 1)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="limit">Max Posts/Day</Label>
                <Input
                  id="limit"
                  type="number"
                  min="1"
                  max="500"
                  value={limit}
                  onChange={(e) => setLimit(parseInt(e.target.value) || 200)}
                />
              </div>
            </div>

            <div className="flex gap-3">
              <Button
                onClick={handleFetch}
                disabled={loading}
                className="flex-1 bg-primary hover:bg-primary/90"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Fetching...
                  </>
                ) : (
                  'Fetch Posts'
                )}
              </Button>

              <Button
                onClick={handleDownloadCSV}
                disabled={posts.length === 0 || loading}
                variant="outline"
                className="flex-1"
              >
                <Download className="mr-2 h-4 w-4" />
                Download CSV
              </Button>
            </div>
          </CardContent>
        </Card>

        {posts.length > 0 && (
          <Card className="border-border/40 shadow-lg">
            <CardHeader>
              <CardTitle>Results</CardTitle>
              <CardDescription>
                {posts.length} posts ready for export
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="max-h-96 overflow-auto space-y-2">
                {posts.slice(0, 10).map((post, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-secondary/50 border border-border/40 space-y-1"
                  >
                    <div className="font-medium text-foreground">{post.name}</div>
                    <div className="text-sm text-muted-foreground">{post.description}</div>
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-primary hover:underline break-all"
                    >
                      {post.url}
                    </a>
                  </div>
                ))}
                {posts.length > 10 && (
                  <div className="text-center text-sm text-muted-foreground py-2">
                    ... and {posts.length - 10} more posts
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
