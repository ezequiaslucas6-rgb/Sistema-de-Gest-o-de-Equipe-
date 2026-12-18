import { useMemo, useRef, useState } from "react";
import { Button } from "./Button";
import { toast } from "../helpers/toast";
import type { StockData } from "../helpers/stock";
import {
  type AssetCountLine,
  type AssetImportRow,
  countLinesFromAssets,
  diffAssets,
  parseAssetCsv,
  reconcileBalances,
  summarizeAssetCount,
  useAssetMutations,
  useAssetsData,
} from "../helpers/stockAssets";
import { assetCountResult, assetCountSheet, printDocs } from "../helpers/stockAssetPrint";

/**
 * Aba Patrimônio: ativos por técnico, importação do relatório IXC (CSV),
 * conferência unidade a unidade e ficha impressa.
 * PDF do IXC: converter antes (o Muse devolve o CSV) ou exportar CSV do IXC.
 */
export function StockAssetsPanel({ data, checker }: { data: StockData; checker: string }) {
  const assets = useAssetsData();
  const { importAssets, saveAssetCount } = useAssetMutations();
  const [techId, setTechId] = useState<number | null>(null);
  const [pending, setPending] = useState<{ fileName: string; rows: AssetImportRow[] } | null>(null);
  const [countLines, setCountLines] = useState<AssetCountLine[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const tech = data.technicians.find((t) => t.id === techId) ?? null;
  const team = tech?.teamId ? data.teams.find((t) => t.id === tech.teamId) : undefined;
  const myAssets = useMemo(
    () => (assets.data?.assets ?? []).filter((a) => a.active && a.technicianId === techId),
    [assets.data, techId],
  );
  const preview = useMemo(
    () => (pending && techId ? diffAssets(assets.data?.assets ?? [], pending.rows, techId) : null),
    [pending, assets.data, techId],
  );
  const reconciliation = useMemo(() => {
    if (!techId) return [];
    const balances = data.balances
      .filter((b) => b.technicianId === techId)
      .map((b) => {
        const item = data.items.find((i) => i.id === b.itemId);
        return item?.code ? { productCode: item.code, productName: item.name, qty: b.qty } : null;
      })
      .filter((x): x is { productCode: string; productName: string; qty: number } => x != null);
    return reconcileBalances(assets.data?.assets ?? [], techId, balances).filter((r) => r.assetQty > 0 || (r.diff ?? 0) !== 0);
  }, [assets.data, data, techId]);
  const history = (assets.data?.counts ?? []).filter((c) => c.technicianId === techId).slice(0, 10);
  const summary = countLines ? summarizeAssetCount(countLines) : null;

  const onFile = async (file: File) => {
    try {
      const rows = parseAssetCsv(await file.text());
      if (!rows.length) throw new Error("Nenhum patrimônio lido do arquivo.");
      setPending({ fileName: file.name, rows });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
    }
  };

  const applyImport = async () => {
    if (!pending || !techId) return;
    const itemIdByProductCode = new Map(data.items.filter((i) => i.code).map((i) => [i.code!, i.id]));
    const diff = await importAssets.mutateAsync({ technicianId: techId, fileName: pending.fileName, rows: pending.rows, itemIdByProductCode, markLeft: true });
    toast.success(`Patrimônio importado: ${diff.entered.length} entrou, ${diff.kept.length} mantido, ${diff.left.length} saiu.`);
    setPending(null);
  };

  const printSheet = () => {
    if (!tech) return;
    // Ficha única: patrimônio unidade a unidade + material sem patrimônio
    // por quantidade. Se o saldo de um produto com patrimônio for maior que
    // os patrimônios listados, o excedente entra na seção de quantidade
    // (ex.: saldo 5 com 1 patrimônio → 4 sem patrimônio listado).
    const assetQtyByCode = new Map<string, number>();
    for (const a of myAssets) assetQtyByCode.set(a.productCode, (assetQtyByCode.get(a.productCode) ?? 0) + 1);
    const quantityLines = data.balances
      .filter((b) => b.technicianId === tech.id)
      .flatMap((b) => {
        const item = data.items.find((i) => i.id === b.itemId);
        if (!item) return [];
        const assetQty = item.code ? assetQtyByCode.get(item.code) ?? 0 : 0;
        const qtyWithoutAsset = b.qty - assetQty;
        if (qtyWithoutAsset <= 0) return [];
        return [{
          name: assetQty > 0 ? `${item.name} (excedente sem patrimônio listado)` : item.name,
          code: item.code, unit: item.unit,
          balance: qtyWithoutAsset,
          min: item.minQty, max: item.maxQty,
        }];
      })
      .sort((a, b) => `${a.code ?? ""} ${a.name}`.localeCompare(`${b.code ?? ""} ${b.name}`, "pt-BR", { numeric: true }));
    printDocs("Conferência de estoque — ficha única", [
      assetCountSheet({ technician: tech.name, team: team?.name ?? "", checker, date: new Date().toLocaleDateString("pt-BR"), assets: myAssets, quantityLines }),
    ]);
  };

  const finishCount = async (status: "rascunho" | "finalizada") => {
    if (!tech || !countLines) return;
    await saveAssetCount.mutateAsync({
      technicianId: tech.id, teamId: tech.teamId, date: new Date().toLocaleDateString("sv-SE"),
      checker, status, notes: null, lines: countLines,
    });
    toast.success(status === "finalizada" ? "Conferência de patrimônio finalizada." : "Rascunho salvo.");
    if (status === "finalizada") {
      printDocs("Conferência de patrimônio", [
        assetCountResult({ technician: tech.name, team: team?.name ?? "", checker, date: new Date().toLocaleDateString("pt-BR"), status, lines: countLines }),
      ]);
      setCountLines(null);
    }
  };

  if (assets.error) return <p>{(assets.error as Error).message}</p>;

  return (
    <section>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select value={techId ?? ""} onChange={(e) => { setTechId(e.target.value ? Number(e.target.value) : null); setCountLines(null); setPending(null); }}>
          <option value="">Escolha o colaborador…</option>
          {data.technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".csv,.txt" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        <Button variant="outline" disabled={!tech} onClick={() => fileRef.current?.click()}>Importar patrimônio (CSV do IXC)</Button>
        <Button variant="outline" disabled={!tech} onClick={printSheet}>Imprimir ficha única (com + sem patrimônio)</Button>
        <Button disabled={!tech || !myAssets.length} onClick={() => setCountLines(countLinesFromAssets(assets.data?.assets ?? [], tech!.id))}>
          Conferir unidade a unidade
        </Button>
      </div>

      {preview && pending && (
        <div>
          <h3>Prévia — {pending.fileName}</h3>
          <p>Entrou: <b>{preview.entered.length}</b> · Mantido: <b>{preview.kept.length}</b> · Saiu: <b>{preview.left.length}</b> · Mudou de técnico: <b>{preview.movedFrom.length}</b></p>
          {preview.left.length > 0 && <p>Saiu: {preview.left.map((a) => a.assetCode).join(", ")}</p>}
          {preview.movedFrom.length > 0 && <p>Veio de outro técnico: {preview.movedFrom.map((m) => m.row.assetCode).join(", ")}</p>}
          {preview.problems.map((p) => <p key={p}>{p}</p>)}
          <p>Material sem patrimônio não é alterado.</p>
          <Button disabled={preview.problems.length > 0 || importAssets.isPending} onClick={() => void applyImport()}>Aplicar importação</Button>{" "}
          <Button variant="ghost" onClick={() => setPending(null)}>Cancelar</Button>
        </div>
      )}

      {tech && !countLines && (
        <>
          <h3>{tech.name} — {myAssets.length} patrimônio(s)</h3>
          <table>
            <thead><tr><th>Produto</th><th>Cód. patrimônio</th><th>Nº patrimonial</th><th>Série</th><th>MAC</th><th>Almox.</th></tr></thead>
            <tbody>
              {myAssets.map((a) => (
                <tr key={a.assetCode}><td>{a.productCode} {a.productName}</td><td>{a.assetCode}</td><td>{a.assetNumber ?? "—"}</td><td>{a.serialNumber ?? "—"}</td><td>{a.mac ?? "—"}</td><td>{a.warehouseCode ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
          {reconciliation.length > 0 && (
            <>
              <h3>Saldo × patrimônios</h3>
              <table>
                <thead><tr><th>Produto</th><th>Patrimônios</th><th>Saldo sistema</th><th>Diferença</th></tr></thead>
                <tbody>
                  {reconciliation.map((r) => (
                    <tr key={r.productCode}><td>{r.productCode} {r.productName}</td><td>{r.assetQty}</td><td>{r.balanceQty ?? "—"}</td><td>{r.diff == null ? "—" : r.diff === 0 ? "ok" : r.diff}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {history.length > 0 && (
            <>
              <h3>Histórico de conferências</h3>
              {history.map((c) => {
                const s = summarizeAssetCount(c.lines);
                return <p key={c.id}>{c.date} · {c.checker} · {c.status} · encontrados {s.found}/{s.total}{s.missing.length ? ` · faltantes: ${s.missing.map((l) => l.assetCode).join(", ")}` : ""}</p>;
              })}
            </>
          )}
        </>
      )}

      {tech && countLines && summary && (
        <div>
          <h3>Conferência — {tech.name}: {summary.found}/{summary.total} encontrados, {summary.missing.length} faltantes, {summary.pending} pendentes</h3>
          <table>
            <thead><tr><th>Produto</th><th>Cód. patrimônio</th><th>Nº patrimonial</th><th>Série</th><th>MAC</th><th>Encontrado</th><th>Faltante</th></tr></thead>
            <tbody>
              {countLines.map((l, i) => (
                <tr key={l.assetCode}>
                  <td>{l.productCode} {l.productName}</td><td>{l.assetCode}</td><td>{l.assetNumber ?? "—"}</td><td>{l.serialNumber ?? "—"}</td><td>{l.mac ?? "—"}</td>
                  <td><input type="checkbox" checked={l.found === true} onChange={() => setCountLines(countLines.map((x, j) => (j === i ? { ...x, found: true } : x)))} /></td>
                  <td><input type="checkbox" checked={l.found === false} onChange={() => setCountLines(countLines.map((x, j) => (j === i ? { ...x, found: false } : x)))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button variant="outline" onClick={() => void finishCount("rascunho")}>Salvar rascunho</Button>{" "}
          <Button disabled={summary.pending > 0} onClick={() => void finishCount("finalizada")}>Finalizar e imprimir resultado</Button>{" "}
          <Button variant="ghost" onClick={() => setCountLines(null)}>Cancelar</Button>
        </div>
      )}
    </section>
  );
}
