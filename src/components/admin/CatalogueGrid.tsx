import Link from "next/link";
import { deleteProduct, quickSetProductStatus, quickUpdateVariant } from "@/app/admin/actions/catalog";
import { ActionForm } from "@/components/admin/ActionForm";
import { ProductImage } from "@/components/ui/ProductImage";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { paiseToRupeesString } from "@/lib/money";

type Inventory = { on_hand: number; reserved: number } | { on_hand: number; reserved: number }[] | null;

export interface CatalogueProduct {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "active" | "archived";
  is_featured: boolean;
  is_bestseller: boolean;
  product_images: { url: string; sort_order: number }[];
  product_categories: { categories: { name: string } | null }[];
  product_variants: { id: string; sku: string; label: string; price_paise: number; compare_at_paise: number | null; is_active: boolean; sort_order: number; inventory: Inventory }[];
}

const STATUS_LABEL = { active: "Live on store", draft: "Draft (hidden)", archived: "Archived (hidden)" } as const;
const inv = (i: Inventory) => (Array.isArray(i) ? i[0] : i) ?? { on_hand: 0, reserved: 0 };

/** Card grid of products with in-place price, stock and status editing, and delete. */
export function CatalogueGrid({ products }: { products: CatalogueProduct[] }) {
  if (!products.length) return <p className="card p-6 text-center text-sm text-muted">No products match.</p>;
  return (
    <ul className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
      {products.map((p) => {
        const image = [...p.product_images].sort((a, b) => a.sort_order - b.sort_order)[0];
        const variants = [...p.product_variants].sort((a, b) => a.sort_order - b.sort_order);
        const collections = p.product_categories.map((c) => c.categories?.name).filter(Boolean).join(" · ");
        return (
          <li key={p.id} className="card flex flex-col overflow-hidden">
            <div className="flex gap-4 p-4">
              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md bg-almond-100">
                <ProductImage src={image?.url} alt={p.name} sizes="96px" />
              </div>
              <div className="min-w-0 flex-1">
                <Link href={`/admin/products/${p.id}`} className="font-semibold text-walnut hover:underline">{p.name}</Link>
                <p className="mt-0.5 truncate text-xs text-muted">{collections || "No collection"}</p>
                <p className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={p.status === "active" ? "approved" : p.status === "archived" ? "cancelled" : "pending"} label={STATUS_LABEL[p.status]} />
                  {p.is_featured && <span className="rounded-full bg-almond-100 px-2 py-0.5 text-[11px] text-walnut">Featured</span>}
                  {p.is_bestseller && <span className="rounded-full bg-almond-100 px-2 py-0.5 text-[11px] text-walnut">Bestseller</span>}
                  {!image && <span className="rounded-full bg-saffron/15 px-2 py-0.5 text-[11px] text-saffron-600">No photo</span>}
                </p>
              </div>
            </div>

            <div className="border-t border-line px-4 py-3">
              <p className="mb-2 text-[11px] font-semibold tracking-wider text-muted uppercase">Pack sizes · price · stock</p>
              <ul className="space-y-2">
                {variants.map((v) => {
                  const stock = inv(v.inventory);
                  return (
                    <li key={v.id} className={v.is_active ? "" : "opacity-60"}>
                      <ActionForm action={quickUpdateVariant} submitLabel="Save" variant="outline" pendingLabel="…" className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="variant_id" value={v.id} />
                        <div className="w-20">
                          <span className="block text-xs font-semibold">{v.label}</span>
                          <span className="block truncate text-[10px] text-muted" title={v.sku}>{v.is_active ? v.sku : "Inactive"}</span>
                        </div>
                        <label className="w-20 text-[10px] text-muted">
                          Price ₹
                          <input name="price" defaultValue={paiseToRupeesString(Number(v.price_paise))} inputMode="decimal" required className="input px-2 py-1 text-sm" aria-label={`${p.name} ${v.label} price`} />
                        </label>
                        <label className="w-20 text-[10px] text-muted">
                          MRP ₹
                          <input name="compare_at" defaultValue={v.compare_at_paise ? paiseToRupeesString(Number(v.compare_at_paise)) : ""} inputMode="decimal" className="input px-2 py-1 text-sm" aria-label={`${p.name} ${v.label} MRP`} />
                        </label>
                        <label className="w-16 text-[10px] text-muted" title={stock.reserved ? `${stock.reserved} reserved by open orders` : undefined}>
                          Stock
                          <input name="stock" defaultValue={stock.on_hand} inputMode="numeric" required className={`input px-2 py-1 text-sm ${stock.on_hand - stock.reserved <= 0 ? "text-danger" : ""}`} aria-label={`${p.name} ${v.label} stock`} />
                        </label>
                      </ActionForm>
                    </li>
                  );
                })}
                {!variants.length && <li className="text-sm text-muted">No pack sizes yet. <Link href={`/admin/products/${p.id}`} className="underline">Add one</Link>.</li>}
              </ul>
            </div>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line bg-almond-100/40 px-4 py-3">
              <ActionForm action={quickSetProductStatus} submitLabel="Update" variant="outline" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="product_id" value={p.id} />
                <select name="status" defaultValue={p.status} className="input w-auto py-1.5 text-sm" aria-label={`${p.name} status`}>
                  <option value="active">Live on store</option>
                  <option value="draft">Draft (hidden)</option>
                  <option value="archived">Archived (hidden)</option>
                </select>
              </ActionForm>
              <Link href={`/admin/products/${p.id}`} className="btn-primary py-2">Edit all details</Link>
              {p.status === "active" && <Link href={`/product/${p.slug}`} target="_blank" className="text-xs text-walnut underline">View on store</Link>}
              <details className="ml-auto">
                <summary className="cursor-pointer text-xs font-semibold text-danger">Remove…</summary>
                <ActionForm action={deleteProduct} submitLabel="Delete permanently" variant="danger" pendingLabel="Deleting…" className="mt-2 space-y-2">
                  <input type="hidden" name="product_id" value={p.id} />
                  <label className="block text-xs text-muted">
                    Type DELETE to confirm. Ordered products can only be archived.
                    <input name="confirm" autoComplete="off" required className="input mt-1 py-1 text-sm" />
                  </label>
                </ActionForm>
              </details>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
