import type { ReactNode } from "react";
import { AlertTriangle, LoaderCircle } from "lucide-react";

export function DataState({
  state,
  title,
  children,
}: {
  state: "loading" | "empty" | "unavailable";
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid h-full min-h-32 place-items-center p-6 text-center">
      <div className="max-w-sm text-[12px] text-muted-foreground">
        {state === "loading" ? (
          <LoaderCircle className="mx-auto mb-2 size-5 animate-spin text-primary" />
        ) : (
          <AlertTriangle className="mx-auto mb-2 size-5 text-warning" />
        )}
        <div className="font-semibold text-foreground">{title}</div>
        {children && <div className="mt-1">{children}</div>}
      </div>
    </div>
  );
}
