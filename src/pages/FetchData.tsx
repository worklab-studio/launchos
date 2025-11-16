import { ProductHuntFetcher } from "@/components/ProductHuntFetcher";

export default function FetchData() {
  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Scraper</h1>
        <p className="text-muted-foreground mt-1">Scrape and import Product Hunt posts</p>
      </div>

      <ProductHuntFetcher />
    </div>
  );
}
