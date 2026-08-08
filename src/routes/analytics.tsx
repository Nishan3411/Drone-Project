import { createFileRoute } from "@tanstack/react-router";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Panel } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics — AegisDrone AI" },
      {
        name: "description",
        content:
          "Operational analytics for autonomous drone fleets: success rate, AI confidence trend, detection mix, battery curves and response times.",
      },
      { property: "og:title", content: "Analytics — AegisDrone AI" },
      {
        property: "og:description",
        content: "Fleet performance and AI accuracy analytics for drone mission operations.",
      },
    ],
  }),
  component: AnalyticsPage,
});

const axis = { fontSize: 10, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  fontSize: 11,
  borderRadius: 2,
};
const PIE_COLORS = [
  "var(--primary)",
  "var(--chart-2)",
  "var(--warning)",
  "var(--muted-foreground)",
];

function KPI({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="panel px-4 py-3">
      <div className="label-xs">{label}</div>
      <div className="num mt-1 text-[26px] font-semibold leading-none text-primary">{value}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{sub}</div>
    </div>
  );
}

function AnalyticsPage() {
  const { analytics } = useMission();
  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight">Operational Analytics</h1>
        <p className="text-[12px] text-muted-foreground">
          Fleet performance, AI accuracy and mission efficiency across the last 6 months.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KPI label="Mission success rate" value="96%" sub="+1.4% vs last month" />
        <KPI label="Avg AI confidence" value="94.1%" sub="Rolling 7-week mean" />
        <KPI label="Avg response time" value="3.4 s" sub="Detection → operator decision" />
        <KPI label="Sorties this week" value="50" sub="Across 4 airframes" />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="MISSION SUCCESS RATE" eyebrow="Monthly" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.successRate}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="month" tick={axis} stroke="var(--border)" />
                <YAxis tick={axis} stroke="var(--border)" width={30} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-sunken)" }} />
                <Bar dataKey="success" fill="var(--primary)" radius={[2, 2, 0, 0]} />
                <Bar dataKey="aborted" fill="var(--destructive)" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="AI CONFIDENCE TREND" eyebrow="Weekly" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.confidenceTrend}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="week" tick={axis} stroke="var(--border)" />
                <YAxis domain={[80, 100]} tick={axis} stroke="var(--border)" width={30} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="confidence"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={{ r: 2, fill: "var(--primary)" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="DETECTION CATEGORIES" eyebrow="805 objects" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.categories}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={50}
                  outerRadius={85}
                  paddingAngle={2}
                  stroke="var(--card)"
                >
                  {analytics.categories.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="BATTERY CONSUMPTION" eyebrow="Typical sortie" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.battery}>
                <defs>
                  <linearGradient id="batfill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="min" tick={axis} stroke="var(--border)" unit="m" />
                <YAxis tick={axis} stroke="var(--border)" width={30} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="consumption"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  fill="url(#batfill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="RESPONSE TIME" eyebrow="Seconds to decision" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.responseTime}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tick={axis} stroke="var(--border)" />
                <YAxis tick={axis} stroke="var(--border)" width={30} unit="s" />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="sec"
                  stroke="var(--success)"
                  strokeWidth={2}
                  dot={{ r: 2, fill: "var(--success)" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="MISSION ACTIVITY" eyebrow="Sorties per day" bodyClassName="p-4">
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.activity}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tick={axis} stroke="var(--border)" />
                <YAxis tick={axis} stroke="var(--border)" width={30} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-sunken)" }} />
                <Bar dataKey="missions" fill="var(--chart-2)" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </div>
  );
}
