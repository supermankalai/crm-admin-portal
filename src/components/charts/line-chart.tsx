"use client";

import { CartesianGrid, Line, LineChart as ReLineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Single-series trend: a 2px line with point markers and a crosshair tooltip (no fill). */
export function LineChart({ data, valueLabel, height = 240 }: { data: { label: string; value: number }[]; valueLabel: string; height?: number }) {
  return (
    <div role="img" aria-label={`${valueLabel}: ${data.map((d) => `${d.label} ${d.value}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height={height}>
        <ReLineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.7} />
          <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11.5} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} width={36} stroke="var(--muted-foreground)" fontSize={11.5} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "4 4" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="rounded-[12px] border bg-popover px-3 py-2 text-xs shadow-card">
                  <div className="font-medium text-foreground">{label}</div>
                  <div className="text-muted-foreground">
                    <span className="font-semibold text-foreground tabular-nums">{Number(payload[0].value).toLocaleString("en-IN")}</span> {valueLabel}
                  </div>
                </div>
              ) : null
            }
          />
          <Line
            type="monotone"
            dataKey="value"
            name={valueLabel}
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 }}
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
          />
        </ReLineChart>
      </ResponsiveContainer>
    </div>
  );
}
