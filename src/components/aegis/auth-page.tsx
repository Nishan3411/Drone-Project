import { Link } from "@tanstack/react-router";
import { Check, Circle, Eye, EyeOff, PackageCheck, ScanSearch, UserCheck } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const STEPS = [
  { icon: ScanSearch, title: "Scout finds", text: "On-device AI spots people in the flood video." },
  {
    icon: UserCheck,
    title: "Human confirms",
    text: "An operator checks each person before anything flies.",
  },
  {
    icon: PackageCheck,
    title: "Courier delivers",
    text: "A second drone drops the right kit where they are.",
  },
];

/** The frame every account page shares: what AeroGuard does on the left, the form on the right. */
export function AuthPage({
  title,
  text,
  children,
}: {
  title: string;
  text?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-surface p-10 lg:flex">
        <div aria-hidden className="tech-grid pointer-events-none absolute inset-0 opacity-50" />
        <Brand className="relative" />
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            Find people stranded in floods. Drop the right kit where they are.
          </h2>
          <ol className="mt-8 space-y-5">
            {STEPS.map(({ icon: Icon, title: step, text: detail }, index) => (
              <li key={step} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-card text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-medium">
                    {index + 1}. {step}
                  </span>
                  <span className="block text-sm text-muted-foreground">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <p className="relative text-sm text-muted-foreground">
          The AI runs in the browser. Every drop is approved by a person.
        </p>
      </aside>
      <main className="grid place-items-center p-6">
        <div className="w-full max-w-sm">
          <Brand className="mb-8 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

function Brand({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn("flex w-fit items-center gap-3", className)}>
      <img src="/brand/aeroguard-icon.png" alt="" className="size-10 rounded-md object-cover" />
      <span className="text-lg font-semibold">AeroGuard</span>
    </Link>
  );
}

export const AUTH_FIELD = "mb-4 block text-sm font-medium";
export const AUTH_LINK = "text-sm text-primary underline-offset-4 hover:underline";

export function AuthMessage({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "mb-4 rounded-md border px-3 py-2 text-sm",
        tone === "error"
          ? "border-destructive/40 bg-destructive/10 text-destructive"
          : "border-success/40 bg-success/10 text-success",
      )}
    >
      {children}
    </div>
  );
}

/** Same rules as `strongPassword` on the server. */
const PASSWORD_RULES = [
  { label: "12 or more characters", test: (value: string) => value.length >= 12 },
  {
    label: "Upper and lower case letters",
    test: (value: string) => /[a-z]/.test(value) && /[A-Z]/.test(value),
  },
  { label: "A number", test: (value: string) => /[0-9]/.test(value) },
  { label: "A symbol, such as ! or #", test: (value: string) => /[^A-Za-z0-9]/.test(value) },
];

export const isStrongPassword = (value: string) =>
  value.length <= 128 && PASSWORD_RULES.every((rule) => rule.test(value));

export function PasswordField({
  label,
  value,
  onChange,
  isNew = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shows the password rules and ticks each one off while typing. */
  isNew?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <div className="relative mt-1.5">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={isNew ? "new-password" : "current-password"}
          aria-describedby={isNew ? `${id}-rules` : undefined}
          maxLength={128}
          required
          className="h-10 pr-10"
        />
        <button
          type="button"
          onClick={() => setVisible((shown) => !shown)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {isNew && (
        <ul id={`${id}-rules`} className="mt-2 space-y-1 text-sm text-muted-foreground">
          {PASSWORD_RULES.map((rule) => {
            const met = rule.test(value);
            return (
              <li key={rule.label} className={cn("flex items-center gap-2", met && "text-success")}>
                {met ? <Check className="size-3.5" /> : <Circle className="size-3.5" />}
                {rule.label}
                {met && <span className="sr-only">(done)</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
