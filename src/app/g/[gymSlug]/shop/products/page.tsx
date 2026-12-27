import type { Metadata } from "next";
import { Package } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney, minorToMajorInput } from "@/domain/money";
import { SHOP_CATEGORY_LABELS } from "@/domain/shop";
import { initials } from "@/lib/utils";
import { placedCount } from "@/server/services/shop/orders";
import { listProducts } from "@/server/services/shop/products";
import { shopAvailable } from "@/server/services/shop/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ShopNotInPlan, ShopTabs } from "../shop-tabs";
import { ProductDialog } from "./product-dialog";
import { ArchiveProductButton, ProductSwitch } from "./product-row-switches";

export const metadata: Metadata = { title: "Shop products" };

export default async function ShopProductsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "shop.orders")) return <AccessDenied what="the shop" />;
  if (!shopAvailable(ctx)) return <ShopNotInPlan slug={ctx.gym.slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const [products, placed] = await Promise.all([listProducts(ctx), placedCount(ctx)]);
  const canManage = hasPermission(ctx, "shop.manage") && ctx.access.writable && !ctx.supportSessionId;
  const slug = ctx.gym.slug;

  return (
    <>
      <PageHeader
        title="Shop"
        description="What members can order in the app. Switch off In stock when you run out; hidden products don't show in the app."
        actions={canManage && <ProductDialog gymSlug={slug} currency={ctx.gym.currency} />}
      />
      <ShopTabs slug={slug} active="products" placed={placed} />
      <Panel
        className="mt-5"
        title={products.length > 0 ? `${products.length} ${products.length === 1 ? "product" : "products"}` : undefined}
        description={products.length > 0 ? `${products.filter((p) => p.isVisible && p.inStock).length} showing in the app and in stock.` : undefined}
        body="flush"
      >
        {products.length === 0 ? (
          <EmptyState icon={<Package />} title="No products yet" description="Add what you sell at the desk: supplements, T-shirts, shakers, drinks." action={canManage && <ProductDialog gymSlug={slug} currency={ctx.gym.currency} />} />
        ) : (
          <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>In stock</TableHead>
                <TableHead>Visible</TableHead>
                {canManage && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      {p.photoId ? (
                        // eslint-disable-next-line @next/next/no-img-element -- served by the gym's file route, sized by CSS
                        <img src={`/api/g/${slug}/files/${p.photoId}`} alt="" className="size-11 shrink-0 rounded-[12px] border object-cover" />
                      ) : (
                        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[12px] bg-muted text-xs font-semibold text-foreground/70">
                          {initials(p.name)}
                        </span>
                      )}
                      <div>
                        <span className="font-medium">{p.name}</span>
                        {p.options.length > 0 && <span className="block text-xs text-muted-foreground">{p.options.join(", ")}</span>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{SHOP_CATEGORY_LABELS[p.category]}</TableCell>
                  <TableCell className="font-medium tabular-nums">{formatMoney(p.priceMinor, p.currency)}</TableCell>
                  <TableCell>
                    <ProductSwitch gymSlug={slug} productId={p.id} field="inStock" label={`In stock: ${p.name}`} checked={p.inStock} disabled={!canManage} />
                  </TableCell>
                  <TableCell>
                    <ProductSwitch gymSlug={slug} productId={p.id} field="isVisible" label={`Visible: ${p.name}`} checked={p.isVisible} disabled={!canManage} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <ProductDialog
                          gymSlug={slug}
                          currency={ctx.gym.currency}
                          product={{ productId: p.id, name: p.name, description: p.description ?? "", category: p.category, price: minorToMajorInput(p.priceMinor), options: p.options.join(", "), inStock: p.inStock, isVisible: p.isVisible, photoId: p.photoId }}
                        />
                        <ArchiveProductButton gymSlug={slug} productId={p.id} name={p.name} />
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
