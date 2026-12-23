import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ClipboardList, X } from "lucide-react";
import { FlightHud, type FlightState } from "@/components/aegis/flight-hud";
import { MISSION_STATE_LABEL } from "@/components/aegis/drone-status";
import { MissionMap, type MapInsets } from "@/components/aegis/mission-map";
import {
  MissionPlanner,
  simulatorToTelemetry,
  useMissionPlans,
} from "@/components/aegis/mission-planner";
import { useScoutPosition, useWideScreen } from "@/components/aegis/use-map-view";
import { Button } from "@/components/ui/button";
import { distanceMeters } from "@/lib/geo";
import type { Waypoint } from "@/lib/mission-types";
import { useMission } from "@/lib/mission-store";
import { cn, humanize } from "@/lib/utils";

export const Route = createFileRoute("/navigation")({
  head: () => ({
    meta: [
      { title: "Map & missions — AeroGuard" },
      {
        name: "description",
        content:
          "Fly along with the scout drone in 3D: its search route, camera view and flight instruments, with the mission planner alongside.",
      },
    ],
  }),
  component: FlightPage,
});

const FLIGHT_INSETS: MapInsets = { top: 3, right: 4, bottom: 13, left: 1 };
const PLANNING_INSETS: MapInsets = { ...FLIGHT_INSETS, left: 24 };
/** Without a drone there are no panels along the bottom. */
const NO_DRONE_INSETS: MapInsets = { top: 3, right: 4, bottom: 1, left: 24 };

const NO_ROUTE: Waypoint[] = [];

function FlightPage() {
  const { demoMode, home, missionState, waypoints } = useMission();
  const wide = useWideScreen();
  const plans = useMissionPlans();
  const demoScout = useScoutPosition();
  // Outside the demo, planning is what this page is for until a drone reports in.
  const [planning, setPlanning] = useState(!demoMode);

  const report = plans.droneTelemetry;
  const scout = useMemo(
    () =>
      report
        ? simulatorToTelemetry(
            report,
            distanceMeters({ lat: report.latitude, lng: report.longitude }, home) / 1000,
          )
        : demoScout,
    [demoScout, home, report],
  );
  const planned = plans.selected?.waypoints;
  // The demo scout flies its own search route; a plan opened next to it is only drawn.
  const flownRoute = demoMode ? waypoints : (planned ?? NO_ROUTE);
  const showPlan = planning && Boolean(planned?.length);
  const route = showPlan ? planned! : flownRoute;
  const state: FlightState = demoMode
    ? {
        label: MISSION_STATE_LABEL[missionState],
        auto: missionState === "ACTIVE" || missionState === "RTH",
        manual: missionState === "MANUAL",
        returning: missionState === "RTH",
      }
    : {
        label: humanize(report?.flightState ?? "FLYING"),
        auto: true,
        manual: false,
        returning: /RETURN|RTH/.test(report?.flightState ?? ""),
      };

  return (
    <div className="relative flex flex-col gap-3 p-3 lg:block lg:h-full lg:p-0">
      <h1 className="sr-only">Map and missions</h1>
      <MissionMap
        view="flight"
        scout={scout}
        route={route}
        flown={route === flownRoute}
        insets={
          !wide ? undefined : !scout ? NO_DRONE_INSETS : planning ? PLANNING_INSETS : FLIGHT_INSETS
        }
        className="h-[60vh] min-h-[24rem] rounded-xl lg:absolute lg:inset-0 lg:h-auto lg:min-h-0 lg:rounded-none"
      />
      {!planning && (
        <Button
          variant="outline"
          onClick={() => setPlanning(true)}
          className="glass self-start hover:bg-card lg:absolute lg:left-40 lg:top-3 lg:z-10"
        >
          <ClipboardList /> Plan a mission
        </Button>
      )}
      {planning && (
        <section
          aria-label="Mission planner"
          className={cn(
            "glass z-10 flex flex-col lg:absolute lg:left-3 lg:top-3 lg:w-[23rem]",
            scout ? "lg:bottom-[13.5rem]" : "lg:bottom-8",
          )}
        >
          <header className="flex items-center justify-between border-b border-border py-2 pl-4 pr-2">
            <h2 className="text-base font-semibold">Mission planner</h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close the mission planner"
              onClick={() => setPlanning(false)}
            >
              <X />
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <MissionPlanner plans={plans} />
          </div>
        </section>
      )}
      {scout && <FlightHud scout={scout} route={flownRoute} state={state} planning={planning} />}
    </div>
  );
}
