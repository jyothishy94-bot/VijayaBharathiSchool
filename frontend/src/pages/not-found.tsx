import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="w-full flex items-center justify-center py-12">
      <Card className="w-full max-w-md mx-4 bg-slate-900 border-slate-800">
        <CardContent className="pt-6 flex flex-col items-center text-center gap-4">
          <div className="p-3 bg-rose-500/10 text-rose-400 rounded-full border border-rose-500/20">
            <AlertCircle className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-100">404 Page Not Found</h1>
            <p className="mt-2 text-xs text-slate-400">
              The requested administrative channel does not exist.
            </p>
          </div>
          <Link href="/" className="mt-2 text-xs text-amber-400 hover:text-amber-300 font-semibold underline">
            Return to Dashboard
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
