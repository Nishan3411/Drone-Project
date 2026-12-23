import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

/** A button for a risky flight command that asks the operator to confirm it first. */
export function ConfirmAction({
  label,
  title,
  description,
  onConfirm,
  tone = "critical",
  icon,
}: {
  label: string;
  title: string;
  description: string;
  onConfirm: () => void;
  tone?: "critical" | "warning" | undefined;
  icon?: ReactNode | undefined;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-sm border px-3 py-2 text-xs font-bold transition-colors",
            tone === "critical"
              ? "border-destructive/50 bg-destructive/12 text-destructive hover:bg-destructive/20"
              : "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20",
          )}
        >
          {icon}
          {label}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="border-destructive/30 bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-xs">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="text-xs">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-xs font-bold text-destructive-foreground hover:bg-destructive/90"
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
