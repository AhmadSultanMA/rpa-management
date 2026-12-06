"use client";

import { LifecycleStatus } from "@prisma/client";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { LIFECYCLE_META } from "@/lib/tokens";

export function LifecycleChart({
  data,
}: {
  data: Array<{ status: LifecycleStatus; count: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center text-xs leading-relaxed text-muted-foreground">
        No projects match current filters.
      </div>
    );
  }

  const chartData = data.map((d) => ({
    name: LIFECYCLE_META[d.status]?.label ?? d.status,
    value: d.count,
    color: LIFECYCLE_META[d.status]?.hex ?? "#64748B",
  }));

  return (
    <div className="h-44 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chartData}
            dataKey="value"
            nameKey="name"
            innerRadius={42}
            outerRadius={68}
            paddingAngle={2}
          >
            {chartData.map((entry, index) => (
              <Cell key={index} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--popover)",
              color: "var(--popover-foreground)",
              borderColor: "var(--border)",
              borderRadius: "10px",
              fontSize: "12px",
              lineHeight: "1.5",
            }}
            itemStyle={{
              fontFamily: "var(--font-mono)",
              fontVariantNumeric: "tabular-nums",
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
