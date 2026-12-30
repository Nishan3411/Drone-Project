import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Package, ScanEye } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { AREA_SEARCH_TIME_SCALE } from "@/providers/mock/area-search-flight";
import { openRescueTargets } from "@/domain/mission/rescue-workflow";
import { COURIER_PHASE_LABEL } from "@/services/api/fleet-service";
import { cn } from "@/lib/utils";
import { bayWeightKg, courierDetail, scoutHeadline } from "./drone-status";
import { Meter } from "./primitives";

const DETAILS_LINK =
  "inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline";

/**
 * The two drones: the scout finds people and fixes their GPS position, the courier carries the
 * kits there. In live mode, without the courier simulation, only the scout is shown. Each links
 * to its full view on the Drones page.
 */
export function FleetPanel({ className }: { className?: string }) {
  const { fleet, telemetry, verifiedRescueTargets, drone, missionState, areaSearch } = useMission();
  const waiting = openRescueTargets(verifiedRescueTargets).length;
  const courier = fleet?.available ? fleet.courier : undefined;
  const busy = !!courier && courier.phase !== "AT_BASE";

  return (
    <section aria-label="Drones" className={cn("glass divide-y divide-border", className)}>
      <div className="flex gap-3 p-3">
        <div className="relative grid size-10 shrink-0 place-items-center rounded-full bg-elevated text-foreground">
          <ScanEye className="size-5" />
          <span className="absolute inset-0 animate-ping rounded-full border border-foreground/20" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {courier ? "Drone 1 · Scout" : "Scout drone"}{" "}
              <span className="num">{fleet?.available ? fleet.scout.id : drone.id}</span>
            </span>
            <Link
              to="/drones"
              search={{ drone: "scout" }}
              className={DETAILS_LINK}
              aria-label="Scout drone details"
            >
              Details <ArrowRight className="size-3" />
            </Link>
          </div>
          <div className="text-sm font-semibold leading-snug">
            {scoutHeadline(missionState, waiting, areaSearch)}
          </div>
          <div className="num mt-1 text-xs text-muted-foreground">
            Battery {telemetry.battery.toFixed(0)}% · {telemetry.altitude.toFixed(0)} m up ·{" "}
            {verifiedRescueTargets.length} found
          </div>
        </div>
      </div>

      {courier && (
        <div className="flex gap-3 p-3">
          <div
            className={cn(
              "relative grid size-10 shrink-0 place-items-center rounded-full",
              busy ? "bg-warning/15 text-warning" : "bg-elevated text-foreground",
            )}
          >
            <Package className="size-5" />
            {busy && (
              <span className="absolute inset-0 animate-ping rounded-full border border-warning/40" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Drone 2 · Courier <span className="num">{courier.id}</span>
              </span>
              <Link
                to="/drones"
                search={{ drone: "courier" }}
                className={DETAILS_LINK}
                aria-label="Courier drone details"
              >
                Details <ArrowRight className="size-3" />
              </Link>
            </div>
            <div className={cn("text-sm font-semibold leading-snug", busy && "text-warning")}>
              {COURIER_PHASE_LABEL[courier.phase]}
            </div>
            <div className="text-xs text-muted-foreground">{courierDetail(courier)}</div>
            <div className="mt-2 space-y-1">
              <div className="num flex justify-between text-xs text-muted-foreground">
                <span>Kit bay</span>
                <span className="text-foreground">
                  {bayWeightKg(courier)} / {courier.capacityKg} kg
                </span>
              </div>
              <Meter
                value={(bayWeightKg(courier) / courier.capacityKg) * 100}
                className="bg-warning"
              />
            </div>
            {courier.stops.length > 0 && (
              <ol className="mt-2 flex flex-wrap items-center gap-1" aria-label="Courier route">
                <li className="text-xs text-muted-foreground">Base</li>
                {courier.stops.map((stop) => (
                  <li
                    key={stop.supplyMissionId}
                    className={cn(
                      "num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                      stop.status === "DELIVERED"
                        ? "bg-success/15 text-success"
                        : stop.status === "SKIPPED"
                          ? "bg-elevated text-muted-foreground line-through"
                          : "bg-warning/15 text-warning",
                    )}
                  >
                    {stop.status === "DELIVERED" && <Check className="size-3" />}
                    {stop.targetId}
                  </li>
                ))}
                <li className="text-xs text-muted-foreground">Base</li>
              </ol>
            )}
          </div>
        </div>
      )}

      {fleet?.available && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          Simulated drones. The courier flies at {fleet.courier.cruiseSpeedMps} m/s; flights play{" "}
          {fleet.timeScale}× faster.
          {areaSearch && ` The scout's search plays ${AREA_SEARCH_TIME_SCALE}× faster.`}
        </p>
      )}
    </section>
  );
}
