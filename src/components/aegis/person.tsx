import type { VerifiedRescueTarget } from "@/lib/mission-types";
import { cn } from "@/lib/utils";
import {
  TONE_BG,
  TONE_FG,
  TONE_RING,
  TONE_TEXT,
  needIcon,
  needLabel,
  personTone,
} from "./person-status";

const SIZE = {
  sm: "size-8",
  md: "size-11",
  lg: "size-14",
  xl: "size-20",
} as const;

const BADGE = {
  sm: "size-4 [&_svg]:size-2.5",
  md: "size-5 [&_svg]:size-3",
  lg: "size-6 [&_svg]:size-3.5",
  xl: "size-7 [&_svg]:size-4",
} as const;

/**
 * The person the drone found: the operator-confirmed snapshot from the drone video when there
 * is one, with a coloured ring for their status and a badge for what they need.
 */
export function PersonAvatar({
  target,
  size = "md",
  className,
}: {
  target: VerifiedRescueTarget;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const tone = personTone(target);
  const Icon = needIcon(target);
  return (
    <span className={cn("relative inline-block shrink-0", SIZE[size], className)}>
      <span
        className={cn(
          "block size-full overflow-hidden rounded-full bg-elevated ring-2 ring-offset-2 ring-offset-card",
          TONE_RING[tone],
        )}
      >
        {target.photo ? (
          <img
            src={target.photo}
            alt={`Drone snapshot of ${target.id}`}
            className="size-full object-cover"
            draggable={false}
          />
        ) : (
          <span className={cn("grid size-full place-items-center", TONE_TEXT[tone])}>
            <Icon className="size-1/2" aria-hidden />
          </span>
        )}
      </span>
      {target.photo && (
        <span
          className={cn(
            "absolute -bottom-1 -right-1 grid place-items-center rounded-full ring-2 ring-card",
            BADGE[size],
            TONE_BG[tone],
            TONE_FG[tone],
          )}
          title={needLabel(target)}
        >
          <Icon aria-hidden />
        </span>
      )}
    </span>
  );
}
