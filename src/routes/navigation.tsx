import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { MissionMap } from "@/components/aegis/mission-map";
import { Panel, StatusBadge } from "@/components/aegis/primitives";
import {
  missionService,
  type ApiMission,
  type WaypointInput,
} from "@/services/api/mission-service";
import { useAuth } from "@/lib/auth-context";
import { readOperatorSettings } from "@/lib/operator-settings";
import type { Waypoint } from "@/lib/mission-types";
import { io } from "socket.io-client";
import { runtimeConfig } from "@/config/runtime";
import { authToken } from "@/services/api/api-client";

export const Route = createFileRoute("/navigation")({ component: NavigationPage });
const empty: WaypointInput = {
  name: "Waypoint",
  action: "NAVIGATE",
  lat: 22.2954808,
  lng: 73.3604398,
  altitude: 50,
};

function NavigationPage() {
  const { user } = useAuth();
  const [missions, setMissions] = useState<ApiMission[]>([]);
  const [selected, setSelected] = useState<ApiMission>();
  const [form, setForm] = useState(empty);
  const [message, setMessage] = useState("");
  const [droneTelemetry, setDroneTelemetry] = useState<{
    deviceId: string;
    battery: number;
    altitude: number;
    speed: number;
    heading: number;
    latitude: number;
    longitude: number;
    flightState: string;
  } | null>(null);
  const refresh = useCallback(
    async (id?: string) => {
      const list = await missionService.list();
      setMissions(list);
      const missionId = id ?? selected?.id ?? list[0]?.id;
      if (missionId) setSelected(await missionService.get(missionId));
    },
    [selected?.id],
  );
  useEffect(() => {
    void refresh();
    const socket = io(runtimeConfig.socketUrl, {
      transports: ["websocket"],
      auth: { token: authToken.get() },
    });
    const update = () => void refresh();
    if (selected?.id) socket.emit("mission:join", selected.id);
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
      socket.disconnect();
    };
  }, [refresh, selected?.id]);
  const editable = selected?.status === "DRAFT" || selected?.status === "PENDING";
  const canEdit = editable && (user?.role === "operator" || user?.role === "commander");
  const act = async (fn: () => Promise<unknown>) => {
    setMessage("");
    try {
      await fn();
      await refresh(selected?.id);
      setMessage("Saved to the authoritative mission record.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Mission update failed");
    }
  };
  return (
    <div className="space-y-3">
      <header>
        <h1 className="font-display text-[28px] font-bold">Mission Planner</h1>
        <p className="text-xs text-muted-foreground">
          Persisted route planning · server-authoritative validation · no physical drone dispatch
        </p>
      </header>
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
            className="rounded border border-border px-3 py-2 text-xs"
          >
            <b>{m.id}</b> · {m.status}
          </button>
        ))}
      </div>
      {!selected ? (
        <Panel title="MISSIONS">
          <p className="p-4 text-sm text-muted-foreground">
            Create a response mission from an in-progress verified alert.
          </p>
        </Panel>
      ) : (
        <>
          <Panel title="MISSION DETAILS" eyebrow={selected.id}>
            <div className="grid gap-2 p-4 text-xs md:grid-cols-4">
              <span>Alert: {selected.alertId ?? "—"}</span>
              <span>Type: {selected.type}</span>
              <span>Assigned: {selected.assignedTo ?? "Unassigned"}</span>
              <StatusBadge tone={selected.status === "AUTHORIZED" ? "success" : "warning"}>
                {selected.status}
              </StatusBadge>
            </div>
          </Panel>
          {runtimeConfig.defaultDataMode === "simulator" && (
            <Panel title="SIMULATOR DRONE" eyebrow={droneTelemetry?.deviceId ?? "SIM-DRONE-001"}>
              <div className="grid gap-2 p-4 text-xs md:grid-cols-4">
                <StatusBadge tone={droneTelemetry ? "success" : "warning"}>
                  {droneTelemetry ? "CONNECTED" : "AWAITING TELEMETRY"}
                </StatusBadge>
                <span>Flight: {droneTelemetry?.flightState ?? "CONNECTED"}</span>
                <span>Battery: {droneTelemetry?.battery.toFixed(1) ?? "--"}%</span>
                <span>Altitude: {droneTelemetry?.altitude.toFixed(1) ?? "--"} m</span>
                <span>Speed: {droneTelemetry?.speed.toFixed(1) ?? "--"} m/s</span>
                <span>Heading: {droneTelemetry?.heading.toFixed(0) ?? "--"}Â°</span>
                <span className="md:col-span-2">
                  GPS:{" "}
                  {droneTelemetry
                    ? `${droneTelemetry.latitude.toFixed(6)}, ${droneTelemetry.longitude.toFixed(6)}`
                    : "--"}
                </span>
              </div>
            </Panel>
          )}
          <div className="grid gap-3 xl:grid-cols-[330px_1fr]">
            <Panel
              title="PERSISTED WAYPOINTS"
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
                      <option>NAVIGATE</option>
                      <option>HOVER</option>
                      <option>TARGET</option>
                      <option>RETURN_HOME</option>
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
            <MissionMap
              className="h-[650px]"
              plannedWaypoints={selected.waypoints ?? []}
              planningOnly={!droneTelemetry}
              {...(droneTelemetry
                ? {
                    droneTelemetry: {
                      battery: droneTelemetry.battery,
                      altitude: droneTelemetry.altitude,
                      speed: droneTelemetry.speed,
                      verticalSpeed: 0,
                      signal: 100,
                      satellites: 14,
                      distanceHome: 0,
                      flightTimeSec: 0,
                      cpuTemp: 0,
                      windSpeed: 0,
                      heading: droneTelemetry.heading,
                      lat: droneTelemetry.latitude,
                      lng: droneTelemetry.longitude,
                      deviceId: droneTelemetry.deviceId,
                      provider: "simulator",
                      flightState: droneTelemetry.flightState,
                    },
                  }
                : {})}
            />
          </div>
        </>
      )}
    </div>
  );
}
