import { printDocs, qty, type PrintLine } from "./stockPrint";
import type { AssetCountLine, StockAsset } from "./stockAssetsCore";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

/**
 * Ficha de conferência com patrimônio unidade a unidade + material sem
 * patrimônio por quantidade, na mesma folha.
 */
export function assetCountSheet(o: {
  technician: string;
  team: string;
  checker: string;
  date: string;
  assets: StockAsset[]; // ativos do técnico
  quantityLines: PrintLine[]; // sem patrimônio (saldo do sistema)
}): string {
  const byProduct = new Map<string, StockAsset[]>();
  for (const a of o.assets.filter((x) => x.active)) {
    const arr = byProduct.get(`${a.productCode} ${a.productName}`) ?? [];
    arr.push(a);
    byProduct.set(`${a.productCode} ${a.productName}`, arr);
  }
  const assetRows = [...byProduct.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([product, list]) => {
      const rows = list
        .sort((a, b) => a.assetCode.localeCompare(b.assetCode, "pt-BR", { numeric: true }))
        .map(
          (a) =>
            `<tr><td class="c">☐</td><td>${esc(a.assetCode)}</td><td>${esc(a.assetNumber ?? "—")}</td><td>${esc(a.serialNumber ?? "—")}</td><td>${esc(a.mac ?? "—")}</td><td class="blank"></td></tr>`,
        )
        .join("");
      return `<h2>${esc(product)} — ${list.length} patrimônio(s)</h2>
        <table><thead><tr><th class="c">Conf.</th><th>Cód. patrimônio</th><th>Nº patrimonial</th><th>Nº de série</th><th>MAC</th><th>Obs.</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join("");
  const qtyRows = o.quantityLines
    .map(
      (l) =>
        `<tr><td>${esc(l.code ?? "")}</td><td>${esc(l.name)}</td><td>${esc(l.unit)}</td><td class="r">${qty(l.balance)}</td><td class="blank"></td><td class="blank"></td></tr>`,
    )
    .join("");
  const totalAssets = o.assets.filter((a) => a.active).length;
  return `<header><h1>Conferência de estoque com patrimônio</h1><div class="brand">Nortetel · Escala Técnica<br/>Impresso em ${new Date().toLocaleString("pt-BR")}</div></header>
    <p class="meta">Colaborador: <b>${esc(o.technician)}</b> · Dupla: <b>${esc(o.team || "—")}</b><br/>Conferente: <b>${esc(o.checker)}</b> · Data: ____/____/______ <span style="color:#777">(saldo de ${esc(o.date)})</span></p>
    ${assetRows || "<p>Sem patrimônios cadastrados para este colaborador.</p>"}
    <p class="tot">Patrimônios encontrados: ______ / ${totalAssets}</p>
    ${o.quantityLines.length ? `<h2>Material sem patrimônio (quantidade)</h2>
    <table><thead><tr><th>Código</th><th>Item</th><th>Un</th><th class="r">Saldo sistema</th><th>Contado</th><th>Obs.</th></tr></thead><tbody>${qtyRows}</tbody></table>` : ""}
    <div class="sign"><div>${esc(o.checker)}<br/>Almoxarifado</div><div>${esc(o.technician)}<br/>Colaborador</div></div>`;
}

/** Resultado da conferência de patrimônio: faltantes por número. */
export function assetCountResult(o: {
  technician: string;
  team: string;
  checker: string;
  date: string;
  status: string;
  lines: AssetCountLine[];
}): string {
  const missing = o.lines.filter((l) => l.found === false);
  const found = o.lines.filter((l) => l.found === true).length;
  const rows = o.lines
    .map(
      (l) =>
        `<tr class="${l.found === false ? "neg" : ""}"><td>${esc(l.productCode)} ${esc(l.productName)}</td><td>${esc(l.assetCode)}</td><td>${esc(l.assetNumber ?? "—")}</td><td>${esc(l.serialNumber ?? "—")}</td><td>${esc(l.mac ?? "—")}</td><td class="c">${l.found == null ? "—" : l.found ? "encontrado" : "<b>FALTANTE</b>"}</td><td>${esc(l.note ?? "")}</td></tr>`,
    )
    .join("");
  return `<header><h1>Conferência de patrimônio</h1><div class="brand">Nortetel · Escala Técnica<br/>Impresso em ${new Date().toLocaleString("pt-BR")}</div></header>
    <p class="meta">Colaborador: <b>${esc(o.technician)}</b> · Dupla: <b>${esc(o.team || "—")}</b> · Data: <b>${esc(o.date)}</b><br/>Conferente: <b>${esc(o.checker)}</b> · Status: <b>${esc(o.status)}</b> · Encontrados: <b>${found}/${o.lines.length}</b> · Faltantes: <b>${missing.length}</b>${missing.length ? ` (${missing.map((l) => esc(l.assetCode)).join(", ")})` : ""}</p>
    <table><thead><tr><th>Produto</th><th>Cód. patrimônio</th><th>Nº patrimonial</th><th>Nº de série</th><th>MAC</th><th class="c">Resultado</th><th>Obs.</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sign"><div>${esc(o.checker)}<br/>Almoxarifado</div><div>${esc(o.technician)}<br/>Colaborador</div></div>`;
}

export { printDocs };
