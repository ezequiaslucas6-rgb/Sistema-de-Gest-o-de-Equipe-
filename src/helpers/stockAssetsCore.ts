/** Patrimônio (ativos por técnico) — lógica pura, sem React/Supabase, testável isolada. */

export interface StockAsset {
  id?: number;
  technicianId: number;
  itemId: number | null;
  warehouseCode: string | null; // almoxarifado IXC
  productCode: string;
  productName: string;
  assetCode: string; // código de patrimônio IXC (chave única)
  assetNumber: string | null;
  serialNumber: string | null;
  mac: string | null;
  status: string;
  acquiredOn: string | null;
  active: boolean;
}

/** Linha lida do relatório de patrimônio do IXC (PDF convertido ou CSV). */
export interface AssetImportRow {
  productCode: string;
  productName: string;
  assetCode: string;
  assetNumber: string | null;
  serialNumber: string | null;
  mac: string | null;
  warehouseCode: string | null;
  status: string | null;
  acquiredOn: string | null;
}

export interface AssetDiff {
  /** patrimônios novos para este técnico */
  entered: AssetImportRow[];
  /** já eram dele e continuam */
  kept: AssetImportRow[];
  /** estavam com ele, não vieram no arquivo (saiu) — só do mesmo almoxarifado/técnico */
  left: StockAsset[];
  /** vieram no arquivo mas estavam ativos com outro técnico */
  movedFrom: { row: AssetImportRow; fromTechnicianId: number }[];
  /** linhas repetidas/inválidas no arquivo */
  problems: string[];
}

const clean = (v: string | null | undefined) => {
  const s = String(v ?? "").trim();
  return s === "" || s === "—" || s === "-" ? null : s;
};

export function normalizeAssetRow(r: AssetImportRow): AssetImportRow {
  return {
    productCode: String(r.productCode ?? "").trim(),
    productName: String(r.productName ?? "").trim(),
    assetCode: String(r.assetCode ?? "").trim(),
    assetNumber: clean(r.assetNumber),
    serialNumber: clean(r.serialNumber),
    mac: clean(r.mac)?.replace(/[^0-9A-Fa-f]/g, "").toUpperCase() || null,
    warehouseCode: clean(r.warehouseCode),
    status: clean(r.status),
    acquiredOn: clean(r.acquiredOn),
  };
}

/**
 * Prévia da importação: compara o arquivo com os ativos atuais.
 * Nunca mexe em material sem patrimônio; "saiu" só marca ativos do próprio
 * técnico que não vieram no arquivo (e só quando o arquivo é do almoxarifado dele).
 */
export function diffAssets(current: StockAsset[], rows: AssetImportRow[], technicianId: number): AssetDiff {
  const problems: string[] = [];
  const seen = new Set<string>();
  const valid: AssetImportRow[] = [];
  for (const raw of rows) {
    const r = normalizeAssetRow(raw);
    if (!r.assetCode || !r.productCode) {
      problems.push(`Linha sem código de patrimônio/produto: ${r.productName || "(sem nome)"}`);
      continue;
    }
    if (seen.has(r.assetCode)) {
      problems.push(`Patrimônio repetido no arquivo: ${r.assetCode}`);
      continue;
    }
    seen.add(r.assetCode);
    valid.push(r);
  }
  const activeByCode = new Map(current.filter((a) => a.active).map((a) => [a.assetCode, a]));
  const entered: AssetImportRow[] = [];
  const kept: AssetImportRow[] = [];
  const movedFrom: AssetDiff["movedFrom"] = [];
  for (const r of valid) {
    const cur = activeByCode.get(r.assetCode);
    if (!cur) entered.push(r);
    else if (cur.technicianId === technicianId) kept.push(r);
    else movedFrom.push({ row: r, fromTechnicianId: cur.technicianId });
  }
  const left = current.filter((a) => a.active && a.technicianId === technicianId && !seen.has(a.assetCode));
  return { entered, kept, left, movedFrom, problems };
}

/** Quantidade derivada dos ativos por produto (para reconciliar com o Relatório de Produtos). */
export function assetQtyByProduct(assets: StockAsset[], technicianId: number): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of assets) {
    if (!a.active || a.technicianId !== technicianId) continue;
    m.set(a.productCode, (m.get(a.productCode) ?? 0) + 1);
  }
  return m;
}

export interface BalanceReconciliation {
  productCode: string;
  productName: string;
  assetQty: number; // contagem de patrimônios
  balanceQty: number | null; // saldo do Relatório de Produtos
  diff: number | null; // saldo − patrimônios (ex.: ONU FiberHome Fabio: 5 − 1 = 4)
}

/** Compara saldo importado × nº de patrimônios, produto a produto. */
export function reconcileBalances(
  assets: StockAsset[],
  technicianId: number,
  balances: { productCode: string; productName: string; qty: number }[],
): BalanceReconciliation[] {
  const qty = assetQtyByProduct(assets, technicianId);
  const names = new Map<string, string>();
  for (const a of assets) if (a.technicianId === technicianId) names.set(a.productCode, a.productName);
  const out: BalanceReconciliation[] = [];
  const codes = new Set([...qty.keys(), ...balances.map((b) => b.productCode)]);
  for (const code of codes) {
    const bal = balances.find((b) => b.productCode === code);
    const assetQty = qty.get(code) ?? 0;
    if (assetQty === 0 && bal == null) continue;
    out.push({
      productCode: code,
      productName: bal?.productName ?? names.get(code) ?? code,
      assetQty,
      balanceQty: bal ? bal.qty : null,
      diff: bal ? bal.qty - assetQty : null,
    });
  }
  return out.sort((a, b) => a.productName.localeCompare(b.productName, "pt-BR"));
}

// ---------- leitura CSV (ficha/modelo e exportações) ----------

const HEADER_ALIASES: Record<string, keyof AssetImportRow> = {
  produto_codigo: "productCode", codigo_produto: "productCode", id_produto: "productCode", cod_produto: "productCode",
  produto: "productName", descricao: "productName", nome: "productName",
  codigo_patrimonio: "assetCode", patrimonio_codigo: "assetCode", cod_patrimonio: "assetCode",
  numero_patrimonial: "assetNumber", n_patrimonial: "assetNumber", num_patrimonial: "assetNumber",
  numero_serie: "serialNumber", n_serie: "serialNumber", serie: "serialNumber",
  mac: "mac",
  almoxarifado: "warehouseCode", id_almox: "warehouseCode", almox: "warehouseCode",
  situacao: "status", status: "status",
  data_aquisicao: "acquiredOn", aquisicao: "acquiredOn",
};

const normHeader = (h: string) =>
  h.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export function parseAssetCsv(text: string): AssetImportRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) return [];
  const sep = [";", "\t", ","].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const split = (line: string) => {
    const cells: string[] = [];
    let cell = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === sep) { cells.push(cell); cell = ""; }
      else cell += ch;
    }
    cells.push(cell);
    return cells.map((c) => c.trim());
  };
  const headers = split(lines[0]).map((h) => HEADER_ALIASES[normHeader(h)] ?? null);
  if (!headers.includes("assetCode")) throw new Error("CSV sem coluna de código de patrimônio.");
  const rows: AssetImportRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = split(line);
    const row: Record<string, string | null> = {
      productCode: "", productName: "", assetCode: "", assetNumber: null, serialNumber: null,
      mac: null, warehouseCode: null, status: null, acquiredOn: null,
    };
    headers.forEach((field, i) => { if (field) row[field] = cells[i] ?? null; });
    if (row.assetCode) rows.push(normalizeAssetRow(row as unknown as AssetImportRow));
  }
  return rows;
}

// ---------- conferência unidade a unidade ----------

export interface AssetCountLine {
  assetId: number | null;
  assetCode: string;
  productCode: string;
  productName: string;
  assetNumber: string | null;
  serialNumber: string | null;
  mac: string | null;
  found: boolean | null;
  note: string | null;
}

export function countLinesFromAssets(assets: StockAsset[], technicianId: number): AssetCountLine[] {
  return assets
    .filter((a) => a.active && a.technicianId === technicianId)
    .sort((a, b) => a.productName.localeCompare(b.productName, "pt-BR") || a.assetCode.localeCompare(b.assetCode, "pt-BR", { numeric: true }))
    .map((a) => ({
      assetId: a.id ?? null,
      assetCode: a.assetCode,
      productCode: a.productCode,
      productName: a.productName,
      assetNumber: a.assetNumber,
      serialNumber: a.serialNumber,
      mac: a.mac,
      found: null,
      note: null,
    }));
}

export function summarizeAssetCount(lines: AssetCountLine[]) {
  const found = lines.filter((l) => l.found === true);
  const missing = lines.filter((l) => l.found === false);
  const pending = lines.filter((l) => l.found == null);
  return { total: lines.length, found: found.length, missing, pending: pending.length };
}
