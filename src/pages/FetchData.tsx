import { ProductHuntFetcher } from "@/components/ProductHuntFetcher";

export default function FetchData() {
  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Fetch Data</h1>
        <p className="text-muted-foreground mt-1">Fetch products from Product Hunt</p>
      </div>

      <ProductHuntFetcher />
    </div>
  );
}
