"use client";

import { AlertTriangleIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto my-12 max-w-lg rounded-xl border border-rose-500/35 bg-rose-500/5 p-6 text-center space-y-3">
      <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-rose-500/15 text-rose-600">
        <AlertTriangleIcon className="size-5" />
      </div>
      <h2 className="text-base font-semibold">
        Something went wrong while loading this module
      </h2>
      <p className="text-xs text-muted-foreground">
        {error.message || "Unexpected application error."}
      </p>
      <div className="pt-1">
        <Button size="sm" onClick={reset}>
          <RotateCcwIcon className="size-3.5" />
          Retry Module
        </Button>
      </div>
    </div>
  );
}
