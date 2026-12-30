import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { ClassesReport, TrainersReport } from "@/components/analytics/report-sections";

export default async function AnalyticsClasses({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics/classes", "Classes & trainers");
  if (!page.ok) return page.node;
  const { ctx, range, header } = page;
  return (
    <>
      {header({
        title: "Classes & trainers",
        exports: [
          { label: "Export classes", kind: "classes" },
          { label: "Export trainers", kind: "trainers" },
        ],
      })}
      <div className="grid gap-8">
        <section className="grid gap-4">
          <h2 className="type-section">Classes</h2>
          <ClassesReport ctx={ctx} range={range} />
        </section>
        <section className="grid gap-4">
          <h2 className="type-section">Trainers</h2>
          <TrainersReport ctx={ctx} range={range} />
        </section>
      </div>
    </>
  );
}
