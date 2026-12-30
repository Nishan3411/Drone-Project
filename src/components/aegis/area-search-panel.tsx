import { useState } from "react";
import { Home, Pause, Play, Radar, Route as RouteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { AREA_SEARCH_TIME_SCALE, searchedPercent } from "@/providers/mock/area-search-flight";
import { MISSION_STATE_LABEL, areaSearchPhase } from "./drone-status";
import { Meter } from "./primitives";

const BUTTON = "glass hover:bg-card";

/** Sends the scout over the whole mission area. Shown while it flies its usual route. */
export function AreaSearchButton() {
  const { missionState, startAreaSearch } = useMission();
  const [blocked, setBlocked] = useState(false);
  // Someone paused, took over or aborted the flight on purpose; do not undo that from here.
  const held = missionState === "PAUSED" || missionState === "MANUAL" || missionState === "ABORTED";
  return (
    <>
      <Button
        variant="outline"
        className={BUTTON}
        onClick={() => (held ? setBlocked(true) : startAreaSearch())}
      >
        <Radar /> Search whole area
      </Button>
      {blocked && held && (
        <p role="status" className="glass basis-full px-3 py-2 text-sm">
          {MISSION_STATE_LABEL[missionState]}. First press{" "}
          {missionState === "PAUSED" ? "Resume" : "Start"} in the scout's flight controls on the
          Drones page.
        </p>
      )}
    </>
  );
}

/** Progress and controls of a whole-area search. */
export function AreaSearchPanel({ className }: { className?: string }) {
  const { areaSearch: search, missionState, setMissionState, endAreaSearch } = useMission();
  if (!search) return null;
  const percent = searchedPercent(search);
  const { plan, phase } = search;
  const done = phase === "DONE";
  const grounded = phase === "AT_BASE" && missionState !== "ACTIVE";

  return (
    <section aria-label="Whole-area search" className={cn("glass space-y-3 p-4", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">Whole-area search</h2>
        <span className="num text-xl font-bold">{percent}%</span>
      </div>
      <Meter value={percent} className="bg-primary" />
      <p role="status" className="text-sm font-medium">
        {areaSearchPhase(search, missionState)}
      </p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        {[
          ["Lane", `${done ? plan.lanes : plan.laneOf[search.leg]} of ${plan.lanes}`],
          ["Flight", String(search.flights)],
          ["Route", `${Math.round(plan.distanceM / 1000)} km`],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="num font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        {done && percent < 100
          ? "Blue ground was seen by the camera. Check the patches without blue another way."
          : `Blue ground has been seen by the camera. The no-fly zone is not searched. Simulated, ${AREA_SEARCH_TIME_SCALE}× faster than a real flight.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {missionState === "ACTIVE" && !done && (
          <Button size="sm" variant="outline" onClick={() => setMissionState("PAUSED")}>
            <Pause /> Pause
          </Button>
        )}
        {missionState !== "ACTIVE" && !done && (
          <Button size="sm" onClick={() => setMissionState("ACTIVE")}>
            <Play /> Continue search
          </Button>
        )}
        {!done && missionState !== "RTH" && phase !== "AT_BASE" && (
          <Button size="sm" variant="outline" onClick={() => setMissionState("RTH")}>
            <Home /> Return to base
          </Button>
        )}
        {(done || grounded) && (
          <Button size="sm" variant="outline" onClick={endAreaSearch}>
            <RouteIcon /> Fly the usual route
          </Button>
        )}
      </div>
    </section>
  );
}
