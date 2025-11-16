import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ExternalLink, Trash2, Download, ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { TableFilters } from "./TableFilters";
import { DateRange } from "react-day-picker";

interface ProductLaunch {
  id: string;
  name: string;
  description: string | null;
  url: string;
  launch_date: string;
  fetched_at: string;
  emails?: string[] | null;
}

export function ProductLaunchesTable() {
  const [products, setProducts] = useState<ProductLaunch[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [dateRange, setDateRange] = useState<DateRange | undefined>();
  const [distinctDates, setDistinctDates] = useState<string[]>([]);
  const [currentDateIndex, setCurrentDateIndex] = useState(0);

  const fetchProducts = async () => {
    try {
      setLoading(true);
      let query = supabase
        .from("product_launches")
        .select("*")
        .order("launch_date", { ascending: false });

      if (searchQuery) {
        query = query.or(`name.ilike.%${searchQuery}%,description.ilike.%${searchQuery}%`);
      }

      if (dateRange?.from) {
        query = query.gte("launch_date", format(dateRange.from, "yyyy-MM-dd"));
      }

      if (dateRange?.to) {
        query = query.lte("launch_date", format(dateRange.to, "yyyy-MM-dd"));
      }

      const { data, error } = await query;

      if (error) throw error;
      const rows = (data || []) as ProductLaunch[];
      setProducts(rows);

      const dates = Array.from(
        new Set(rows.map((p) => format(new Date(p.launch_date), "yyyy-MM-dd")))
      ).sort((a, b) => (a < b ? 1 : -1));
      setDistinctDates(dates);
      setCurrentDateIndex(0);
    } catch (error) {
      console.error("Error fetching products:", error);
      toast({
        title: "Error",
        description: "Failed to fetch products",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();

    // Subscribe to realtime updates
    const channel = supabase
      .channel("product_launches_changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "product_launches",
        },
        () => {
          fetchProducts();
          toast({
            title: "Data updated",
            description: "New products have been added",
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [searchQuery, dateRange]);

  const handleDelete = async (id: string) => {
    try {
      const { error } = await supabase.from("product_launches").delete().eq("id", id);
      if (error) throw error;
      toast({ title: "Success", description: "Product deleted" });
      fetchProducts();
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete product", variant: "destructive" });
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      const { error } = await supabase
        .from("product_launches")
        .delete()
        .in("id", Array.from(selectedIds));
      if (error) throw error;
      toast({ title: "Success", description: `Deleted ${selectedIds.size} products` });
      setSelectedIds(new Set());
      fetchProducts();
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete products", variant: "destructive" });
    }
  };

  const handleExport = () => {
    const productsToExport = products.filter((p) => selectedIds.has(p.id) || selectedIds.size === 0);
    const csv = [
      ["Name", "Description", "URL", "Launch Date", "Fetched At", "Emails"],
      ...productsToExport.map((p) => [
        p.name,
        p.description || "",
        p.url,
        p.launch_date,
        p.fetched_at,
        (p.emails || []).join(";"),
      ]),
    ]
      .map((row) => row.map((cell) => `"${cell.toString().replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `product-launches-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === products.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(products.map((p) => p.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };

  const handleReset = () => {
    setSearchQuery("");
    setDateRange(undefined);
  };

  const goPrevDate = () => {
    setCurrentDateIndex((idx) => Math.max(0, idx - 1));
  };

  const goNextDate = () => {
    setCurrentDateIndex((idx) => Math.min(distinctDates.length - 1, idx + 1));
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div>
      <TableFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        onReset={handleReset}
      />

      <div className="flex gap-2 mb-4">
        <Button onClick={handleExport} variant="outline">
          <Download className="h-4 w-4 mr-2" />
          Export {selectedIds.size > 0 ? `(${selectedIds.size})` : "All"}
        </Button>
        {selectedIds.size > 0 && (
          <Button onClick={handleBulkDelete} variant="destructive">
            <Trash2 className="h-4 w-4 mr-2" />
            Delete ({selectedIds.size})
          </Button>
        )}
      </div>

      <div className="border rounded-lg">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  checked={selectedIds.size === products.length && products.length > 0}
                  onCheckedChange={toggleSelectAll}
                />
              </TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Launch Date</TableHead>
              <TableHead>Emails</TableHead>
              <TableHead>Website</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                  No products found. Start by fetching data from Product Hunt.
                </TableCell>
              </TableRow>
            ) : (
              products
                .filter((p) =>
                  distinctDates.length === 0
                    ? true
                    : format(new Date(p.launch_date), "yyyy-MM-dd") === distinctDates[currentDateIndex]
                )
                .map((product) => (
                  <TableRow key={product.id}>
                    <TableCell>
                      <Checkbox
                        checked={selectedIds.has(product.id)}
                        onCheckedChange={() => toggleSelect(product.id)}
                      />
                    </TableCell>
                    <TableCell className="font-medium">{product.name}</TableCell>
                    <TableCell>{format(new Date(product.launch_date), "MMM dd, yyyy")}</TableCell>
                    <TableCell className="max-w-md truncate">
                      {product.emails && product.emails.length > 0 ? (
                        product.emails.slice(0, 3).map((e) => (
                          <span key={e} className="inline-block mr-2 text-xs border rounded px-2 py-1">
                            {e}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground text-xs">No emails</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-md truncate">
                      <a href={product.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                        {product.url}
                      </a>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex gap-2 justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => window.open(product.url, "_blank")}
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            try {
                              const { data, error } = await supabase.functions.invoke("enrich-emails", { body: { product_id: product.id, url: product.url, company_name: product.name } });
                              if (error) throw error;
                              const count = (data as any)?.count || 0;
                              toast({ title: count > 0 ? "Emails enriched" : "No senior emails found", description: count > 0 ? `Found ${count} email` : "Try another product or adjust company name" });
                              fetchProducts();
                            } catch (e: any) {
                              toast({ title: "Error", description: e.message || "Failed to enrich emails", variant: "destructive" });
                            }
                          }}
                        >
                          <Mail className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(product.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
            )}
          </TableBody>
        </Table>
      </div>

      {distinctDates.length > 0 && (
        <div className="flex items-center justify-between mt-4">
          <Button variant="outline" onClick={goPrevDate} disabled={currentDateIndex === 0}>
            <ChevronLeft className="h-4 w-4 mr-2" /> Previous Day
          </Button>
          <div className="text-sm text-muted-foreground">
            {format(new Date(distinctDates[currentDateIndex]), "MMM dd, yyyy")} · Day {currentDateIndex + 1} of {distinctDates.length}
          </div>
          <Button variant="outline" onClick={goNextDate} disabled={currentDateIndex >= distinctDates.length - 1}>
            Next Day <ChevronRight className="h-4 w-4 ml-2" />
          </Button>
        </div>
      )}
    </div>
  );
}
