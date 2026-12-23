import { createFileRoute } from "@tanstack/react-router";
import { useMission } from "@/lib/mission-store";
import { useScoutPosition, useWideScreen } from "@/components/aegis/use-map-view";
import { MissionMap, type MapInsets } from "@/components/aegis/mission-map";
import { PeoplePanel } from "@/components/aegis/people-panel";
import { FleetPanel } from "@/components/aegis/fleet-panel";
import { LiveDroneFeed } from "@/components/aegis/live-drone-feed";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — AeroGuard" },
      {
        name: "description",
        content:
          "Live map of the flood rescue: the people the scout drone found, what each needs, and the courier drone carrying their kits.",
      },
    ],
  }),
  component: Dashboard,
});

/** Room the floating panels take on wide screens (rem), so the map frames what is left. */
const PANEL_INSETS: MapInsets = { top: 0.75, right: 21.5, bottom: 3.75, left: 23.5 };

/**
 * Map-first dashboard: the whole rescue on one screen. The map shows both drones, the people and
 * the courier's route; the people who need help, the drones and the scout camera float on top.
 */
function Dashboard() {
  const wide = useWideScreen();
  const { waypoints } = useMission();
  const scout = useScoutPosition();

  return (
    <div className="relative flex flex-col gap-3 p-3 lg:block lg:h-full lg:p-0">
      <h1 className="sr-only">Rescue dashboard</h1>
      <MissionMap
        scout={scout}
        route={waypoints}
        insets={wide ? PANEL_INSETS : undefined}
        className="h-[55vh] min-h-[22rem] rounded-xl lg:absolute lg:inset-0 lg:h-auto lg:min-h-0 lg:rounded-none"
      />
      <PeoplePanel className="max-h-[28rem] lg:absolute lg:bottom-[3.75rem] lg:left-3 lg:top-3 lg:max-h-none lg:w-[22rem]" />
      <div className="flex flex-col gap-3 lg:absolute lg:right-3 lg:top-3 lg:max-h-[calc(100%-4.5rem)] lg:w-[20rem] lg:overflow-y-auto">
        <FleetPanel />
        <LiveDroneFeed />
      </div>
    </div>
  );
}
