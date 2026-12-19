import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { api, ApiError, download } from "../lib/api";
import { refList, useReference } from "../lib/reference";
import { Button } from "./ui/Button";
import { ErrorNote, Notice } from "./ui/State";
import { Table } from "./ui/Table";

type Kind = "sales" | "products" | "expenses" | "counterparties";

interface FieldOption {
  kind: Kind;
  field: string;
  label: string;
  required?: boolean;
}

interface Preview {
  headers: string[];
  mapping: Record<string, number>;
  sample: string[][];
  rowCount: number;
}

interface ImportResult {
  rowCount: number;
  okCount: number;
  errorCount: number;
  createdProducts: number;
  errors: { row: number; message: string }[];
}

/** Upload → check the columns → import. Shared by every kind of data file. */
export function ImportPanel({ kind, onDone }: { kind: Kind; onDone: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const reference = useReference();
  const fields = refList<FieldOption>(reference.data?.groups, "import_fields").filter((option) => option.kind === kind);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [createProducts, setCreateProducts] = useState(true);
  const [duplicate, setDuplicate] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missing = fields.filter((option) => option.required && mapping[option.field] === undefined);

  function reset() {
    setFile(null);
    setPreview(null);
    setDuplicate(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function choose(next: File | undefined) {
    if (!next) return;
    reset();
    setResult(null);
    setError(null);
    if (next.size > 4 * 1024 * 1024) {
      setError("Fayl 4 MB-dan böyükdür. Onu hissələrə bölün və ya CSV kimi saxlayın.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", next);
      const data = await api.upload<Preview>(`/imports/${kind}/preview`, form);
      setFile(next);
      setPreview(data);
      setMapping(data.mapping);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fayl oxunmadı");
    } finally {
      setBusy(false);
    }
  }

  async function run(force = false) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mapping", JSON.stringify(mapping));
      form.append("createProducts", createProducts ? "1" : "0");
      if (force) form.append("force", "1");
      setResult(await api.upload<ImportResult>(`/imports/${kind}`, form));
      reset();
      onDone();
    } catch (err) {
      setDuplicate(err instanceof ApiError && err.status === 409);
      setError(err instanceof Error ? err.message : "İdxal alınmadı");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {!preview && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void choose(event.dataTransfer.files[0]);
          }}
          className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center ${dragging ? "border-accent bg-accent-soft" : "border-line"}`}
        >
          <FileSpreadsheet size={32} className="text-accent" />
          <div>
            <div className="font-medium">Excel və ya CSV faylını bura atın</div>
            <div className="mt-1 text-sm text-muted">Ən çox 4 MB. Birinci sətirdə sütun adları olmalıdır.</div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(event) => void choose(event.target.files?.[0])}
          />
          <div className="flex flex-wrap justify-center gap-3">
            <Button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Upload size={16} /> {busy ? "Oxunur..." : "Fayl seç"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void download(`/imports/${kind}/template`, `numune-${kind}.xlsx`)}>
              <Download size={16} /> Nümunə fayl
            </Button>
          </div>
        </div>
      )}

      {preview && file && (
        <div className="space-y-4 rounded-xl border border-line p-4 sm:p-5">
          <div className="text-sm">
            <b>{file.name}</b> — {preview.rowCount} sətir. Sütunların düzgün tanındığını yoxlayın.
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((option) => (
              <label key={option.field} className="block">
                <span className="mb-1 block text-xs font-medium text-muted">
                  {option.label}
                  {option.required && <span className="text-bad"> *</span>}
                </span>
                <select
                  value={mapping[option.field] ?? ""}
                  onChange={(event) => {
                    const next = { ...mapping };
                    if (event.target.value === "") delete next[option.field];
                    else next[option.field] = Number(event.target.value);
                    setMapping(next);
                  }}
                  className="h-10 w-full rounded-md border border-line bg-surface px-3 text-sm outline-none focus:border-accent"
                >
                  <option value="">— yoxdur —</option>
                  {preview.headers.map((header, index) => (
                    <option key={index} value={index}>
                      {header || `Sütun ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <Table grid head={preview.headers.map((header, index) => header || `Sütun ${index + 1}`)}>
            {preview.sample.map((row, index) => (
              <tr key={index}>
                {row.map((cell, column) => (
                  <td key={column} className="max-w-[220px] truncate text-muted">
                    {cell || "—"}
                  </td>
                ))}
              </tr>
            ))}
          </Table>
          {kind === "sales" && (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={createProducts}
                onChange={(event) => setCreateProducts(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand"
              />
              <span>
                Kataloqda olmayan məhsulları avtomatik yarat
                <span className="block text-xs text-muted">Maya dəyərini sonra «Anbar» səhifəsində yazın — mənfəət avtomatik dəqiqləşəcək.</span>
              </span>
            </label>
          )}
          {missing.length > 0 && <Notice tone="warn">Məcburi sütunu seçin: {missing.map((option) => option.label).join(", ")}</Notice>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="secondary" onClick={reset}>
              Başqa fayl
            </Button>
            {duplicate ? (
              <Button type="button" disabled={busy} onClick={() => void run(true)}>
                Yenə də idxal et
              </Button>
            ) : (
              <Button type="button" disabled={busy || missing.length > 0} onClick={() => void run()}>
                {busy ? "İdxal olunur..." : `${preview.rowCount} sətri idxal et`}
              </Button>
            )}
          </div>
        </div>
      )}

      {error && <ErrorNote message={error} />}
      {result && (
        <Notice tone={result.errorCount ? "warn" : "success"}>
          {result.okCount} sətir idxal edildi
          {result.createdProducts > 0 && `, ${result.createdProducts} yeni məhsul yaradıldı`}
          {result.errorCount > 0 && `, ${result.errorCount} sətir keçilmədi`}.
          {result.errors.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {result.errors.map((item) => (
                <li key={item.row}>
                  Sətir {item.row}: {item.message}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}
    </div>
  );
}
