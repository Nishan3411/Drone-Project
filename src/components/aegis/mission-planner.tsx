import { useCallback, useEffect, useRef, useState } from "react";
import { openAuthenticatedSocket } from "@/services/socket/authenticated-socket";
import { runtimeConfig } from "@/config/runtime";
import { useAuth } from "@/lib/auth-context";
import { useMission } from "@/lib/mission-store";
import type { Telemetry } from "@/lib/mission-types";
import { readOperatorSettings } from "@/lib/operator-settings";
import { cn } from "@/lib/utils";
import {
  missionService,
  type ApiMission,
  type WaypointInput,
} from "@/services/api/mission-service";
import { Panel, StatusBadge } from "./primitives";

interface SimulatorTelemetry {
  deviceId: string;
  battery: number;
  altitude: number;
  speed: number;
  heading: number;
  latitude: number;
  longitude: number;
  flightState: string;
}

/** The server's missions and the simulator drone's reports, kept live over the socket. */
export function useMissionPlans() {
  const [missions, setMissions] = useState<ApiMission[]>([]);
  const [selected, setSelected] = useState<ApiMission>();
  const [droneTelemetry, setDroneTelemetry] = useState<SimulatorTelemetry | null>(null);
  // The mission the user asked for last. A slower, older response must not replace it.
  const wantedId = useRef<string | undefined>(undefined);
  const refresh = useCallback(async (id?: string) => {
    if (id) wantedId.current = id;
    const list = await missionService.list();
    setMissions(list);
    wantedId.current ??= list[0]?.id;
    const missionId = wantedId.current;
    if (!missionId) return;
    const mission = await missionService.get(missionId);
    if (wantedId.current === missionId) setSelected(mission);
  }, []);
  const selectedId = selected?.id;
  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);
  useEffect(() => {
    setDroneTelemetry(null);
    const { socket, close } = openAuthenticatedSocket();
    const update = () => void refresh().catch(() => undefined);
    // Runs on every (re)connection, so live updates resume after the server or network drops.
    socket.on("connect", () => {
      if (selectedId) socket.emit("mission:join", selectedId);
    });
    socket.io.on("reconnect", update);
    socket.on("DRONE_TELEMETRY", (event) => setDroneTelemetry(event));
    for (const event of [
      "MISSION_CREATED",
      "MISSION_ASSIGNED",
      "MISSION_PENDING",
      "MISSION_AUTHORIZED",
      "WAYPOINT_ADDED",
      "WAYPOINT_UPDATED",
      "WAYPOINT_DELETED",
      "ROUTE_UPDATED",
      "WAYPOINT_REACHED",
      "TARGET_REACHED",
      "DRONE_MISSION_STARTED",
      "DRONE_MISSION_COMPLETED",
      "DRONE_MISSION_FAILED",
    ])
      socket.on(event, update);
    return () => {
      socket.io.off("reconnect", update);
      close();
    };
  }, [refresh, selectedId]);
  return { missions, selected, refresh, droneTelemetry };
}

/** The simulator's report in the shape the map and instruments use. */
export function simulatorToTelemetry(report: SimulatorTelemetry, home: Telemetry["distanceHome"]) {
  return {
    battery: report.battery,
    altitude: report.altitude,
    speed: report.speed,
    verticalSpeed: 0,
    signal: 100,
    satellites: 14,
    distanceHome: home,
    flightTimeSec: 0,
    cpuTemp: 0,
    windSpeed: 0,
    heading: report.heading,
    lat: report.latitude,
    lng: report.longitude,
    deviceId: report.deviceId,
    provider: "simulator",
    flightState: report.flightState,
  } satisfies Telemetry;
}

/** Plan a response mission: edit its route, validate it, and take it through authorization. */
export function MissionPlanner({
  plans: { missions, selected, refresh, droneTelemetry },
}: {
  plans: ReturnType<typeof useMissionPlans>;
}) {
  const { user } = useAuth();
  const { home } = useMission();
  const [form, setForm] = useState<WaypointInput>({
    name: "Waypoint",
    action: "NAVIGATE",
    lat: home.lat,
    lng: home.lng,
    altitude: 50,
  });
  const [message, setMessage] = useState("");
  const editable = selected?.status === "DRAFT" || selected?.status === "PENDING";
  const canEdit = editable && (user?.role === "operator" || user?.role === "commander");
  const act = async (fn: () => Promise<unknown>) => {
    setMessage("");
    try {
      await fn();
      await refresh(selected?.id);
      setMessage("Saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Mission update failed");
    }
  };
  return (
    <div className="space-y-3">
      {message && (
        <div role="status" className="rounded border border-primary/30 p-3 text-xs">
          {message}
        </div>
      )}
      <div className="flex gap-2 overflow-x-auto">
        {missions.map((m) => (
          <button
            key={m.id}
            onClick={() => void refresh(m.id)}
            aria-pressed={m.id === selected?.id}
            className={cn(
              "shrink-0 rounded border px-3 py-2 text-xs",
              m.id === selected?.id ? "border-primary text-primary" : "border-border",
            )}
          >
            <b>{m.id}</b> · {m.status}
          </button>
        ))}
      </div>
      {!selected ? (
        <Panel title="Missions">
          <p className="p-4 text-sm text-muted-foreground">
            Create a response mission from an in-progress verified alert.
          </p>
        </Panel>
      ) : (
        <>
          <Panel title="Mission details" eyebrow={selected.id} bodyClassName="">
            <div className="grid gap-2 p-4 text-xs grid-cols-2">
              <span>Alert: {selected.alertId ?? "—"}</span>
              <span>Type: {selected.type}</span>
              <span>Assigned: {selected.assignedTo ?? "Unassigned"}</span>
              <StatusBadge
                className="justify-self-start"
                tone={selected.status === "AUTHORIZED" ? "success" : "warning"}
              >
                {selected.status}
              </StatusBadge>
            </div>
          </Panel>
          {runtimeConfig.defaultDataMode === "simulator" && (
            <Panel
              title="Simulator drone"
              eyebrow={droneTelemetry?.deviceId ?? "SIM-DRONE-001"}
              bodyClassName=""
            >
              <div className="grid gap-2 p-4 text-xs grid-cols-2">
                <StatusBadge
                  className="justify-self-start"
                  tone={droneTelemetry ? "success" : "warning"}
                >
                  {droneTelemetry ? "Connected" : "Waiting for telemetry"}
                </StatusBadge>
                <span>Flight: {droneTelemetry?.flightState ?? "CONNECTED"}</span>
                <span>Battery: {droneTelemetry?.battery.toFixed(1) ?? "--"}%</span>
                <span>Altitude: {droneTelemetry?.altitude.toFixed(1) ?? "--"} m</span>
                <span>Speed: {droneTelemetry?.speed.toFixed(1) ?? "--"} m/s</span>
                <span>Heading: {droneTelemetry?.heading.toFixed(0) ?? "--"}°</span>
                <span className="col-span-2">
                  GPS:{" "}
                  {droneTelemetry
                    ? `${droneTelemetry.latitude.toFixed(6)}, ${droneTelemetry.longitude.toFixed(6)}`
                    : "--"}
                </span>
              </div>
            </Panel>
          )}
          <Panel
            title="Waypoints"
            eyebrow={`${selected.waypoints?.length ?? 0} points`}
            bodyClassName="p-3 space-y-2"
          >
            {(selected.waypoints ?? []).map((w, index) => (
              <div key={w.id} className="rounded border border-border p-2 text-xs">
                <div className="flex justify-between">
                  <b>
                    {index + 1}. {w.name}
                  </b>
                  {canEdit && (
                    <button
                      className="text-destructive"
                      onClick={() =>
                        void act(() => missionService.deleteWaypoint(selected.id, w.id))
                      }
                    >
                      Delete
                    </button>
                  )}
                </div>
                <div className="text-muted-foreground">
                  {w.lat}, {w.lng} · {w.altitude} m · {w.kind}
                </div>
              </div>
            ))}
            {canEdit && (
              <div className="space-y-2 border-t border-border pt-3">
                <input
                  aria-label="Waypoint name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded bg-background p-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    aria-label="Latitude"
                    type="number"
                    step="any"
                    value={form.lat}
                    onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })}
                    className="rounded bg-background p-2"
                  />
                  <input
                    aria-label="Longitude"
                    type="number"
                    step="any"
                    value={form.lng}
                    onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })}
                    className="rounded bg-background p-2"
                  />
                  <input
                    aria-label="Altitude"
                    type="number"
                    value={form.altitude}
                    onChange={(e) => setForm({ ...form, altitude: Number(e.target.value) })}
                    className="rounded bg-background p-2"
                  />
                  <select
                    aria-label="Waypoint action"
                    value={form.action}
                    onChange={(e) =>
                      setForm({ ...form, action: e.target.value as WaypointInput["action"] })
                    }
                    className="rounded bg-background p-2"
                  >
                    <option value="NAVIGATE">Navigate</option>
                    <option value="HOVER">Hover</option>
                    <option value="TARGET">Target</option>
                    <option value="RETURN_HOME">Return home</option>
                  </select>
                </div>
                <button
                  onClick={() => {
                    const { maxAltitude } = readOperatorSettings();
                    if (form.altitude > maxAltitude)
                      return setMessage(
                        `Altitude ${form.altitude} m is above the ${maxAltitude} m ceiling set in Settings.`,
                      );
                    void act(() => missionService.addWaypoint(selected.id, form));
                  }}
                  className="w-full rounded border border-primary/40 p-2 text-primary"
                >
                  Add waypoint
                </button>
              </div>
            )}
            <button
              disabled={!canEdit}
              onClick={() =>
                void act(async () => {
                  const result = await missionService.validateRoute(selected.id);
                  setMessage(
                    `${result.code}: ${result.detail}${result.distanceKm ? ` · ${result.distanceKm} km` : ""}`,
                  );
                })
              }
              className="w-full rounded border border-primary/40 p-2 text-primary disabled:opacity-40"
            >
              Validate route
            </button>
            {canEdit && selected.routeValidationStatus === "VALID" && (
              <button
                onClick={() => void act(() => missionService.submit(selected.id))}
                className="w-full rounded border border-warning/40 p-2 text-warning"
              >
                Save mission as pending
              </button>
            )}
            {user?.role === "commander" && selected.status === "PENDING" && (
              <>
                <button
                  onClick={() => void act(() => missionService.assign(selected.id, user.id))}
                  className="w-full rounded border border-primary/40 p-2 text-primary"
                >
                  Assign to me
                </button>
                <button
                  disabled={!selected.assignedTo}
                  onClick={() => void act(() => missionService.authorize(selected.id))}
                  className="w-full rounded border border-success/40 p-2 text-success disabled:opacity-40"
                >
                  Authorize mission
                </button>
              </>
            )}
            {user?.role === "commander" &&
              selected.status === "AUTHORIZED" &&
              runtimeConfig.defaultDataMode === "simulator" && (
                <button
                  onClick={() => void act(() => missionService.dispatch(selected.id))}
                  className="w-full rounded border border-success/40 p-2 text-success"
                >
                  Dispatch to simulator
                </button>
              )}
          </Panel>
        </>
      )}
    </div>
  );
}
