import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ProductLaunchesTable } from "@/components/crm/ProductLaunchesTable";

export default function ProductLaunches() {
  const navigate = useNavigate();

  return (
    <div>
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold">Product Launches</h1>
          <p className="text-muted-foreground mt-1">Manage your Product Hunt launches</p>
        </div>
        <Button onClick={() => navigate("/fetch")}>
          <Download className="h-4 w-4 mr-2" />
          Fetch New Data
        </Button>
      </div>

      <ProductLaunchesTable />
    </div>
  );
}
