import { gymBase } from "@/lib/gym-url";
import { LinkTabs } from "@/components/link-tabs";

/** Orders | Products, under the Shop page header. */
export function ShopTabs({ slug, active, placed }: { slug: string; active: "orders" | "products"; placed: number }) {
  const base = `${gymBase(slug)}/shop`;
  return (
    <LinkTabs
      label="Shop"
      active={active}
      tabs={[
        { key: "orders", label: "Orders", href: `${base}/orders`, count: placed },
        { key: "products", label: "Products", href: `${base}/products` },
      ]}
    />
  );
}

export function ShopNotInPlan({ slug, canManageBilling }: { slug: string; canManageBilling: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-8 text-center">
      <h1 className="text-xl font-semibold">The gym shop isn&apos;t in your plan</h1>
      <p className="mt-2 text-sm text-muted-foreground">Sell supplements, T-shirts and more in the member app. Members order, then collect and pay at the desk.</p>
      {canManageBilling && (
        <a href={`${gymBase(slug)}/billing`} className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
          See plans
        </a>
      )}
    </div>
  );
}
