"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface WorkloadChartRow {
  picId: string;
  name: string;
  fullName: string;
  team: string;
  activeCount: number;
  highPriorityCount: number;
  doneCount: number;
  totalCount: number;
}

function PicAxisTick({
  x = 0,
  y = 0,
  payload,
}: {
  x?: number;
  y?: number;
  payload?: { value?: string };
}) {
  const raw = payload?.value ?? "";
  const words = raw.split(" ");
  const line1 = words.slice(0, 2).join(" ");
  const line2 = words.slice(2).join(" ");

  return (
    <g transform={`translate(${x},${y})`}>
      {line2 ? (
        <>
          <text
            x={-8}
            y={-5}
            textAnchor="end"
            fontSize={12}
            fontWeight={500}
            fill="var(--foreground)"
          >
            {line1}
          </text>
          <text
            x={-8}
            y={11}
            textAnchor="end"
            fontSize={11}
            fontWeight={400}
            fill="var(--muted-foreground)"
          >
            {line2}
          </text>
        </>
      ) : (
        <text
          x={-8}
          y={4}
          textAnchor="end"
          fontSize={12}
          fontWeight={500}
          fill="var(--foreground)"
        >
          {line1}
        </text>
      )}
    </g>
  );
}

export function WorkloadChart({ data }: { data: WorkloadChartRow[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-xs leading-relaxed text-muted-foreground">
        No assigned tasks match current filters.
      </div>
    );
  }

  const chartHeight = Math.max(296, data.length * 46);

  return (
    <div style={{ height: `${chartHeight}px` }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          barCategoryGap="24%"
          margin={{ top: 8, right: 20, left: 8, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
          <XAxis
            type="number"
            allowDecimals={false}
            fontSize={11}
            tick={{
              fontFamily: "var(--font-mono)",
              fill: "var(--muted-foreground)",
            }}
          />
          <YAxis
            type="category"
            dataKey="fullName"
            width={154}
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={<PicAxisTick />}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.35 }}
            contentStyle={{
              backgroundColor: "var(--popover)",
              color: "var(--popover-foreground)",
              borderColor: "var(--border)",
              borderRadius: "10px",
              fontSize: "12px",
              lineHeight: "1.55",
              boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
            }}
            itemStyle={{
              fontFamily: "var(--font-mono)",
              fontVariantNumeric: "tabular-nums",
            }}
          />
          <Legend
            wrapperStyle={{
              fontSize: "12px",
              fontWeight: 500,
              paddingTop: "8px",
            }}
          />
          <Bar
            dataKey="activeCount"
            name="Active Tasks"
            fill="#3B82F6"
            radius={[0, 4, 4, 0]}
          />
          <Bar
            dataKey="highPriorityCount"
            name="High / Critical"
            fill="#F43F5E"
            radius={[0, 4, 4, 0]}
          />
          <Bar
            dataKey="doneCount"
            name="Done"
            fill="#10B981"
            radius={[0, 4, 4, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
