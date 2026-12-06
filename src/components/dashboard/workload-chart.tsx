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

export function WorkloadChart({ data }: { data: WorkloadChartRow[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
        No assigned tasks match current filters.
      </div>
    );
  }

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis type="number" allowDecimals={false} fontSize={11} />
          <YAxis
            type="category"
            dataKey="name"
            width={118}
            fontSize={11}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "11px" }} />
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
