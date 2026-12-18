import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { toast } from "./toast";
import {
  type AssetCountLine,
  type AssetImportRow,
  type StockAsset,
  diffAssets,
  summarizeAssetCount,
} from "./stockAssetsCore";

export * from "./stockAssetsCore";

export const ASSETS_QUERY_KEY = ["stock-assets"] as const;

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) {
    if (/escala_stock_asset/.test(r.error.message) && /schema cache|does not exist|Could not find/.test(r.error.message)) {
      throw new Error("Tabela de patrimônio ainda não criada: rode migracao-patrimonio.sql no SQL Editor do Supabase.");
    }
    throw new Error(r.error.message);
  }
  return r.data as T;
};

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const str = (v: unknown) => (v == null || v === "" ? null : String(v));

const assetFromRow = (r: Row): StockAsset => ({
  id: num(r.id),
  technicianId: num(r.technician_id),
  itemId: r.item_id == null ? null : num(r.item_id),
  warehouseCode: str(r.warehouse_code),
  productCode: String(r.product_code),
  productName: String(r.product_name),
  assetCode: String(r.asset_code),
  assetNumber: str(r.asset_number),
  serialNumber: str(r.serial_number),
  mac: str(r.mac),
  status: String(r.status ?? "disponivel_tecnico"),
  acquiredOn: str(r.acquired_on),
  active: r.active !== false,
});

export interface AssetCount {
  id: number;
  technicianId: number;
  teamId: number | null;
  date: string;
  checker: string;
  status: "rascunho" | "finalizada";
  notes: string | null;
  finishedAt: string | null;
  lines: AssetCountLine[];
}

export interface AssetsData {
  assets: StockAsset[];
  counts: AssetCount[];
}

async function selectAll(table: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await supabase.from(table).select("*").order("id").range(from, from + 999)) as Row[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function loadAssets(): Promise<AssetsData> {
  const [assets, counts, lines] = await Promise.all([
    selectAll("escala_stock_assets"),
    supabase.from("escala_stock_asset_counts").select("*").order("date", { ascending: false }).order("id", { ascending: false }).limit(200),
    selectAll("escala_stock_asset_count_lines"),
  ]);
  const byCount = new Map<number, AssetCountLine[]>();
  for (const l of lines) {
    const arr = byCount.get(num(l.asset_count_id)) ?? [];
    arr.push({
      assetId: l.asset_id == null ? null : num(l.asset_id),
      assetCode: String(l.asset_code),
      productCode: String(l.product_code),
      productName: String(l.product_name),
      assetNumber: str(l.asset_number),
      serialNumber: str(l.serial_number),
      mac: str(l.mac),
      found: (l.found as boolean | null) ?? null,
      note: str(l.note),
    });
    byCount.set(num(l.asset_count_id), arr);
  }
  return {
    assets: assets.map(assetFromRow),
    counts: (must(counts) as Row[]).map((c) => ({
      id: num(c.id),
      technicianId: num(c.technician_id),
      teamId: c.team_id == null ? null : num(c.team_id),
      date: String(c.date),
      checker: String(c.checker ?? ""),
      status: (c.status as AssetCount["status"]) ?? "rascunho",
      notes: str(c.notes),
      finishedAt: str(c.finished_at),
      lines: byCount.get(num(c.id)) ?? [],
    })),
  };
}

export function useAssetsData() {
  return useQuery({ queryKey: ASSETS_QUERY_KEY, queryFn: loadAssets, placeholderData: (prev) => prev });
}

async function currentEmail() {
  const { data } = await supabase.auth.getUser();
  return data.user?.email ?? null;
}

export interface ImportAssetsInput {
  technicianId: number;
  fileName: string;
  rows: AssetImportRow[];
  /** item do cadastro por código de produto, quando existir */
  itemIdByProductCode: Map<string, number>;
  /** marcar como saiu quem não veio no arquivo (padrão: sim, é o relatório completo do almoxarifado) */
  markLeft: boolean;
}

/**
 * Aplica a importação do relatório de patrimônio.
 * Só toca em escala_stock_assets — material sem patrimônio (saldos) não é zerado nem alterado.
 * Quem saiu vira active=false (histórico), nunca é apagado.
 */
export async function importAssets(input: ImportAssetsInput) {
  const current = (await selectAll("escala_stock_assets")).map(assetFromRow);
  const diff = diffAssets(current, input.rows, input.technicianId);
  if (diff.problems.length) throw new Error(diff.problems.join(" "));
  const now = new Date().toISOString();
  const email = await currentEmail();
  const upserts = [...diff.entered, ...diff.kept, ...diff.movedFrom.map((m) => m.row)].map((r) => ({
    technician_id: input.technicianId,
    item_id: input.itemIdByProductCode.get(r.productCode) ?? null,
    warehouse_code: r.warehouseCode,
    product_code: r.productCode,
    product_name: r.productName,
    asset_code: r.assetCode,
    asset_number: r.assetNumber,
    serial_number: r.serialNumber,
    mac: r.mac,
    status: r.status ?? "disponivel_tecnico",
    acquired_on: r.acquiredOn,
    source: "importacao_ixc",
    imported_at: now,
    imported_by: email,
    active: true,
    updated_at: now,
  }));
  for (let i = 0; i < upserts.length; i += 500) {
    must(await supabase.from("escala_stock_assets").upsert(upserts.slice(i, i + 500), { onConflict: "asset_code" }).select("id"));
  }
  if (input.markLeft && diff.left.length) {
    must(
      await supabase
        .from("escala_stock_assets")
        .update({ active: false, status: "saiu", updated_at: now })
        .in("id", diff.left.map((a) => a.id!))
        .select("id"),
    );
  }
  must(
    await supabase
      .from("escala_stock_imports")
      .insert({
        file_name: input.fileName,
        imported_by: email,
        technicians: 1,
        rows: input.rows.length,
        mapping: { patrimonio: true, entered: diff.entered.length, kept: diff.kept.length, left: input.markLeft ? diff.left.length : 0, moved: diff.movedFrom.length },
      })
      .select("id"),
  );
  return diff;
}

export interface SaveAssetCountInput {
  id?: number;
  technicianId: number;
  teamId: number | null;
  date: string;
  checker: string;
  status: "rascunho" | "finalizada";
  notes: string | null;
  lines: AssetCountLine[];
}

export async function saveAssetCount(input: SaveAssetCountInput): Promise<number> {
  if (!input.checker.trim()) throw new Error("Informe quem fez a conferência.");
  const summary = summarizeAssetCount(input.lines);
  if (input.status === "finalizada" && summary.pending > 0) {
    throw new Error(`Para finalizar, marque encontrado/faltante de todos os patrimônios (${summary.pending} pendentes).`);
  }
  const row = {
    technician_id: input.technicianId,
    team_id: input.teamId,
    date: input.date,
    checker: input.checker.trim(),
    status: input.status,
    notes: input.notes?.trim() || null,
    finished_at: input.status === "finalizada" ? new Date().toISOString() : null,
  };
  let id = input.id;
  if (id) must(await supabase.from("escala_stock_asset_counts").update(row).eq("id", id).select("id"));
  else {
    const created = must(
      await supabase.from("escala_stock_asset_counts").insert({ ...row, created_by: await currentEmail() }).select("id").single(),
    ) as { id: number };
    id = created.id;
  }
  const lines = input.lines.map((l) => ({
    asset_count_id: id,
    asset_id: l.assetId,
    asset_code: l.assetCode,
    product_code: l.productCode,
    product_name: l.productName,
    asset_number: l.assetNumber,
    serial_number: l.serialNumber,
    mac: l.mac,
    found: l.found,
    note: l.note?.trim() || null,
  }));
  if (lines.length) {
    must(await supabase.from("escala_stock_asset_count_lines").upsert(lines, { onConflict: "asset_count_id,asset_code" }).select("id"));
  }
  return id!;
}

export function useAssetMutations() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: ASSETS_QUERY_KEY });
    void qc.invalidateQueries({ queryKey: ["stock"] });
  };
  const fail = (err: Error) => toast.error(err.message);
  return {
    importAssets: useMutation({ mutationFn: importAssets, onSuccess: done, onError: fail }),
    saveAssetCount: useMutation({ mutationFn: saveAssetCount, onSuccess: done, onError: fail }),
  };
}
