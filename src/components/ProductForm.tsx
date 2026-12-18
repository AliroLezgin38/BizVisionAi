import { useState } from "react";
import { api } from "../lib/api";
import { fromInput } from "../lib/format";
import { Button } from "./ui/Button";
import { ErrorNote, Input, Modal } from "./ui/State";

export interface EditableProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  costPrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
}

const money = (qepik: number) => (qepik ? String(qepik / 100) : "");

/** Adds a product, or edits and deletes an existing one. */
export function ProductForm({ product, onClose, onSaved }: { product: EditableProduct | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: product?.name ?? "",
    sku: product?.sku ?? "",
    category: product?.category ?? "",
    brand: product?.brand ?? "",
    unit: product?.unit ?? "ədəd",
    costPrice: money(product?.costPrice ?? 0),
    salePrice: money(product?.salePrice ?? 0),
    stockQty: String(product?.stockQty ?? ""),
    minStock: String(product?.minStock ?? ""),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (value: string) => setForm({ ...form, [key]: value }) });

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yadda saxlanmadı");
      setBusy(false);
    }
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const body = {
      ...form,
      costPrice: fromInput(form.costPrice),
      salePrice: fromInput(form.salePrice),
      stockQty: fromInput(form.stockQty),
      minStock: fromInput(form.minStock),
    };
    void run(() => (product ? api.put(`/products/${product.id}`, body) : api.post("/products", body)));
  }

  return (
    <Modal title={product ? "Məhsulu redaktə et" : "Yeni məhsul"} onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        {error && <ErrorNote message={error} />}
        <Input label="Məhsulun adı" {...field("name")} required />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="SKU / kod" {...field("sku")} />
          <Input label="Ölçü vahidi" {...field("unit")} />
          <Input label="Kateqoriya" {...field("category")} />
          <Input label="Marka" {...field("brand")} />
          <Input label="Maya dəyəri (AZN)" type="number" min={0} step="0.01" {...field("costPrice")} />
          <Input label="Satış qiyməti (AZN)" type="number" min={0} step="0.01" {...field("salePrice")} />
          <Input label="Stok qalığı" type="number" step="0.001" {...field("stockQty")} />
          <Input label="Minimum stok" type="number" min={0} step="0.001" {...field("minStock")} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {product && (
            <button
              type="button"
              disabled={busy}
              className="mr-auto text-sm text-red-600 hover:underline"
              onClick={() => {
                if (window.confirm(`«${product.name}» kataloqdan silinsin? Keçmiş satışlar qalacaq.`)) void run(() => api.del(`/products/${product.id}`));
              }}
            >
              Məhsulu sil
            </button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            Ləğv
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Yadda saxlanılır..." : "Yadda saxla"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
