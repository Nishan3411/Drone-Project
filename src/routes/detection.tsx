import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { LiveDroneFeed } from "@/components/aegis/live-drone-feed";
import { Panel, DataRow, StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import type { ObjectClass } from "@/lib/mission-types";
import { RescueDetectionStudio } from "@/features/rescue-detection/rescue-detection-studio";

export const Route = createFileRoute("/detection")({
  head: () => ({
    meta: [
      { title: "Live Detection — AegisDrone AI" },
      {
        name: "description",
        content:
          "Edge-AI object detection workspace with live bounding boxes, track status and confidence history for every detected target.",
      },
      { property: "og:title", content: "Live Detection — AegisDrone AI" },
      {
        property: "og:description",
        content: "Real-time AI detection and tracking workspace for autonomous drone missions.",
      },
    ],
  }),
  component: DetectionPage,
});

const FILTERS: ("All" | ObjectClass)[] = ["All", "Human", "Animal", "Vehicle", "Fire", "Unknown"];

function DetectionPage() {
  const { detections, selectedTargetId, selectTarget, selectedTarget } = useMission();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const rows = detections.filter((d) => filter === "All" || d.label === filter);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">Rescue Detection</h1>
        <p className="text-[12px] text-muted-foreground">
          Person and animal presence detection with mandatory operator verification
        </p>
      </div>

      <RescueDetectionStudio />

      <div className="grid gap-3 xl:grid-cols-[2fr_1fr]">
        <LiveDroneFeed className="h-[560px]" />

        <div className="grid min-h-0 gap-3 xl:grid-rows-[auto_1fr]">
          <Panel title="DETECTED OBJECTS" eyebrow="Track list" bodyClassName="p-3 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-sm border px-2 py-0.5 text-[11px] font-semibold transition-colors",
                    filter === f
                      ? "border-primary/45 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              {rows.map((d) => (
                <button
                  key={d.id}
                  onClick={() => selectTarget(d.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-sm border border-border bg-elevated/50 px-3 py-2 text-left transition-colors hover:bg-elevated",
                    d.id === selectedTargetId && "ring-selected",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="num text-[11px] text-muted-foreground">{d.id}</div>
                    <div className="text-[13px] font-semibold">{d.label}</div>
                  </div>
                  <div className="num text-[14px] font-semibold text-primary">
                    {d.confidence.toFixed(1)}%
                  </div>
                  <StatusBadge
                    tone={
                      d.status === "TRACKING"
                        ? "success"
                        : d.status === "MONITORING"
                          ? "primary"
                          : "warning"
                    }
                  >
                    {d.status}
                  </StatusBadge>
                </button>
              ))}
              {rows.length === 0 && (
                <div className="py-8 text-center text-[12px] text-muted-foreground">
                  No {filter.toLowerCase()} objects in the current frame.
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title="DETECTION DETAIL"
            eyebrow={selectedTarget?.id ?? "—"}
            bodyClassName="p-4 space-y-3 overflow-y-auto"
          >
            {selectedTarget ? (
              <>
                <div>
                  <DataRow label="Classification" value={selectedTarget.label} tone="primary" />
                  <DataRow
                    label="AI confidence"
                    value={`${selectedTarget.confidence.toFixed(1)}%`}
                    tone="success"
                  />
                  <DataRow
                    label="GPS"
                    value={`${selectedTarget.lat.toFixed(4)}° N, ${selectedTarget.lng.toFixed(4)}° E`}
                  />
                  <DataRow label="First detection" value={selectedTarget.firstSeen} />
                  <DataRow label="Last detection" value={selectedTarget.lastSeen} />
                  <DataRow
                    label="Tracking duration"
                    value={`${Math.floor(selectedTarget.trackedSec / 60)}m ${selectedTarget.trackedSec % 60}s`}
                  />
                  <DataRow
                    label="Priority"
                    value={selectedTarget.priority}
                    tone={selectedTarget.priority === "HIGH" ? "warning" : "default"}
                  />
                  <DataRow
                    label="Decision status"
                    value={selectedTarget.confidence >= 90 ? "ELIGIBLE" : "MONITORING"}
                    tone={selectedTarget.confidence >= 90 ? "success" : "warning"}
                  />
                </div>
                <div>
                  <div className="label-xs mb-1">Confidence history</div>
                  <div className="h-[120px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={selectedTarget.history}>
                        <CartesianGrid stroke="var(--border)" vertical={false} />
                        <XAxis
                          dataKey="t"
                          tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                          stroke="var(--border)"
                        />
                        <YAxis
                          domain={[40, 100]}
                          tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                          stroke="var(--border)"
                          width={28}
                        />
                        <Tooltip
                          contentStyle={{
                            background: "var(--card)",
                            border: "1px solid var(--border)",
                            fontSize: 11,
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="confidence"
                          stroke="var(--primary)"
                          strokeWidth={2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-10 text-center text-[12px] text-muted-foreground">
                Select a detection to inspect its AI record.
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
