// ---------------------------------------------------------------------------
// Reunião S&OE: tipos, regras de pauta e montagem dos dados por CD. Usado pela página (ReuniaoSoe.tsx) e pelo modo
// apresentação (Apresentacao.tsx), para os dois mostrarem exatamente os mesmos números.
// Pauta: departamento → PGC (NAL, OUTROS, PGC, N/A) ou Perecíveis (PERECIVEIS), pela tabela categoria × departamento.
// ---------------------------------------------------------------------------

export type Pauta = "PGC" | "PER";

export const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toUpperCase();

/** Categoria (NOM_CATEG) → departamento (NOM_DEPTO), a tabela usada na reunião. */
const DEPTO_DA_CATEGORIA: Record<string, string> = {
  BAZAR: "NAL", CARNES: "PERECIVEIS", DROGARIAS: "OUTROS", "ELETRO-ELETRONICOS": "NAL", FLV: "PERECIVEIS",
  LIMPEZA: "PGC", LIQUIDA: "PGC", "MERC COMPLEMENTAR": "PGC", "MERCEARIA COMPLEMENTAR": "PGC", "MERCEARIA BASICA": "PGC",
  OUTROS: "OUTROS", "PADARIA PROPRIA": "PERECIVEIS", PAS: "PGC", PEIXARIA: "PERECIVEIS", "PERFUMARIA/DESCARTAVEIS": "PGC",
  POSTOS: "POSTOS", "PROJETOS ESPECIAIS": "OUTROS", SALSICHARIA: "PERECIVEIS", TEXTIL: "NAL",
  // nas agendas alguns CDs já vêm pelo departamento
  NAL: "NAL", PERECIVEIS: "PERECIVEIS",
};
/** Departamento da agenda → pauta. Sem a categoria na tabela (ex.: IMPORTADOS), fica na pauta PGC. */
export const pautaDoDepartamento = (dep: string): Pauta => (DEPTO_DA_CATEGORIA[norm(dep)] === "PERECIVEIS" ? "PER" : "PGC");
/** Categoria do backlog (categoria final do arquivo) → pauta. */
const PERECIVEL_BACKLOG = /CARNE|AVES|FRIOS|LATICIN|PRATOS PRONTOS|PADARIA|PEIXARIA|F\.?\s?L\.?\s?V|SALSICHARIA|PERECIV|CONGELAD|RESFRIAD|HORTIFRUTI/;
export const pautaDoBacklog = (cat: string): Pauta => (PERECIVEL_BACKLOG.test(norm(cat)) ? "PER" : "PGC");
/** Categoria da ocupação → pauta. */
export const pautaDaOcupacao = (cat: string): Pauta => (/PERECIV|FLV/.test(norm(cat)) ? "PER" : "PGC");
/** Área externa (ex.: "Liquida 7801" no 1965): fica fora da visão geral, como no filtro "Externa = Não" do painel. */
export const areaExterna = (cd: number, sub: string) => cd !== 7801 && /7801/.test(sub);

/**
 * CD que entra inteiro numa pauta (todas as categorias: PGC, perecíveis e FLV) e por isso sai das outras pautas.
 * Na pauta PGC, o 1965 (inclui Peixaria, para a agenda bater com o total do CD) e o 1953 entram completos; na pauta
 * Perecíveis, o 1942 (inclui PAS).
 */
const CD_COMPLETO: Record<Pauta, number[]> = { PGC: [1965, 1953], PER: [1942] };
const completoEm = (cd: number): Pauta | null =>
  (Object.keys(CD_COMPLETO) as Pauta[]).find((p) => CD_COMPLETO[p].includes(cd)) ?? null;
/** O dado (de uma categoria da pauta "daPauta") entra no CD nesta pauta? */
export const entraNaPauta = (cd: number, pauta: Pauta, daPauta: Pauta) =>
  completoEm(cd) ? completoEm(cd) === pauta : daPauta === pauta;
/** Categorias da ocupação para filtrar os itens do CD na pauta (vazio = todas). */
export const categoriasDoCd = (cd: number, pauta: Pauta): string[] => (completoEm(cd) === pauta ? [] : CATEGORIAS_OCUPACAO[pauta]);

/** CDs de cada pauta, na ordem dos slides da reunião (só eles aparecem). */
export const ORDEM: Record<Pauta, number[]> = { PGC: [409, 1979, 1974, 1953, 1965], PER: [1942] };
export const NOME_PAUTA: Record<Pauta, string> = { PGC: "PGC (Mercearia)", PER: "Perecíveis" };
/** Categorias da ocupação de cada pauta (o "Categoria Master" do arquivo de itens). */
export const CATEGORIAS_OCUPACAO: Record<Pauta, string[]> = { PGC: ["Mercearia", "Bazar", "Insumos"], PER: ["Perecivel", "Flv"] };
export const DIAS = 5;
export const TIPOS = [
  { v: "CAPACIDADE", t: "1-Capacidade" },
  { v: "REALIZADO", t: "2-Realizado" },
  { v: "DISPONIVEL", t: "3-Disponível" },
  { v: "ADICIONAL", t: "4-Adicional" },
];

export interface ValorAgenda { cd: number; departamento: string; tipo: string; data: string; valor: number }
export interface LinhaBacklog { cd: number; categoria: string; fornecedor: string; nome: string; qtd: number }
export interface ItemOcupacao { plu: string; descricao: string | null; categoria: string; subCategoria: string; qtdPallet: number; qtdCaixa: number | null; coberturaDias: number | null; coberturaInfinita: boolean }
export interface ItensResposta { data: string | null; totalItens: number; totalPallets: number; totalCaixas: number; subCategorias: string[]; itens: ItemOcupacao[] }
export interface OcupacaoLinha { dataOcupacao: string; categoria: string; subCategoria: string; qtdCapacidade: number; qtdOcupada: number; qtdLivre: number; qtdBloqueada: number | null }

/** tipo → dia (AAAA-MM-DD) → valor */
export type ValoresDia = Record<string, Record<string, number>>;
export interface AgendaCd { deptos: { nome: string; v: ValoresDia }[]; total: ValoresDia }
export interface BacklogCd { cats: { cat: string; total: number; ls: LinhaBacklog[] }[]; total: number }
export interface SubOcupacao { n: string; cap: number; oc: number; lv: number; bq: number; pct: number | null }
export interface OcupacaoCd { data: string; subs: SubOcupacao[]; t: { cap: number; oc: number; lv: number; bq: number }; pct: number | null }

export const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};
export const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const fmt = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : Math.round(v).toLocaleString("pt-BR"));
export const fmtP = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
export const titulo = (s: string) => (s.length <= 3 ? s : s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
export const corPct = (p: number | null) => (p == null ? "" : p >= 90 ? "text-rose-600 dark:text-rose-400" : p > 70 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400");

/** CDs da pauta: só os dos slides da reunião, na ordem deles. */
export const cdsDaPauta = (pauta: Pauta): number[] => [...ORDEM[pauta]];

/** Agendas do CD na pauta, por departamento e o total; disponível que não veio no arquivo = capacidade − realizado. */
export function montarAgenda(agendas: ValorAgenda[], cd: number, pauta: Pauta, dias: string[]): AgendaCd {
  const porDepto = new Map<string, ValoresDia>();
  agendas
    .filter((v) => v.cd === cd && norm(v.departamento) !== "TOTAL GERAL" && entraNaPauta(cd, pauta, pautaDoDepartamento(v.departamento)))
    .forEach((v) => {
      const d = porDepto.get(v.departamento) || {};
      (d[v.tipo] ||= {})[v.data] = (d[v.tipo]?.[v.data] || 0) + v.valor;
      porDepto.set(v.departamento, d);
    });
  porDepto.forEach((d) => {
    dias.forEach((dia) => {
      if (d.DISPONIVEL?.[dia] == null && (d.CAPACIDADE?.[dia] != null || d.REALIZADO?.[dia] != null)) {
        (d.DISPONIVEL ||= {})[dia] = (d.CAPACIDADE?.[dia] || 0) - (d.REALIZADO?.[dia] || 0);
      }
    });
  });
  let total: ValoresDia = {};
  porDepto.forEach((d) => TIPOS.forEach(({ v }) => dias.forEach((dia) => {
    if (d[v]?.[dia] != null) (total[v] ||= {})[dia] = (total[v]?.[dia] || 0) + d[v][dia];
  })));
  // CD completo na pauta: o total é a linha "TOTAL GERAL" do arquivo (no 1965 ela tem capacidade que não está em
  // nenhum departamento, e é o número da reunião)
  if (completoEm(cd) === pauta) {
    const geral: ValoresDia = {};
    agendas.filter((v) => v.cd === cd && norm(v.departamento) === "TOTAL GERAL")
      .forEach((v) => ((geral[v.tipo] ||= {})[v.data] = (geral[v.tipo]?.[v.data] || 0) + v.valor));
    if (geral.CAPACIDADE) {
      dias.forEach((dia) => {
        if (geral.DISPONIVEL?.[dia] == null && (geral.CAPACIDADE?.[dia] != null || geral.REALIZADO?.[dia] != null)) {
          (geral.DISPONIVEL ||= {})[dia] = (geral.CAPACIDADE?.[dia] || 0) - (geral.REALIZADO?.[dia] || 0);
        }
      });
      total = geral;
    }
  }
  const deptos = [...porDepto.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([nome, v]) => ({ nome, v }));
  return { deptos, total };
}

/** Backlog do CD na pauta: categoria → fornecedores, da categoria com mais senhas para a com menos. */
export function montarBacklog(backlog: LinhaBacklog[], cd: number, pauta: Pauta): BacklogCd {
  const linhas = backlog.filter((l) => l.cd === cd && entraNaPauta(cd, pauta, pautaDoBacklog(l.categoria)));
  const porCat = new Map<string, LinhaBacklog[]>();
  linhas.forEach((l) => porCat.set(l.categoria, [...(porCat.get(l.categoria) || []), l]));
  const cats = [...porCat.entries()]
    .map(([cat, ls]) => ({ cat, total: ls.reduce((s, l) => s + l.qtd, 0), ls: [...ls].sort((a, b) => b.qtd - a.qtd) }))
    .sort((a, b) => b.total - a.total);
  return { cats, total: cats.reduce((s, c) => s + c.total, 0) };
}

/** Ocupação do CD na pauta (foto mais recente), por subcategoria, da mais ocupada para a menos. */
export function montarOcupacao(todas: OcupacaoLinha[] | undefined, cd: number, pauta: Pauta): OcupacaoCd | null {
  if (!todas) return null;
  const ultima = todas.reduce((m, o) => (o.dataOcupacao > m ? o.dataOcupacao : m), "");
  const ls = todas.filter((o) => o.dataOcupacao === ultima && entraNaPauta(cd, pauta, pautaDaOcupacao(o.categoria)) && !areaExterna(cd, o.subCategoria));
  const subs = [...new Set(ls.map((o) => o.subCategoria))].map((s) => {
    const x = ls.filter((o) => o.subCategoria === s);
    const cap = x.reduce((a, o) => a + (o.qtdCapacidade || 0), 0), oc = x.reduce((a, o) => a + (o.qtdOcupada || 0), 0);
    const lv = x.reduce((a, o) => a + (o.qtdLivre || 0), 0), bq = x.reduce((a, o) => a + (o.qtdBloqueada || 0), 0);
    return { n: s, cap, oc, lv, bq, pct: cap - bq > 0 ? (oc / (cap - bq)) * 100 : null };
  }).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const t = subs.reduce((a, s) => ({ cap: a.cap + s.cap, oc: a.oc + s.oc, lv: a.lv + s.lv, bq: a.bq + s.bq }), { cap: 0, oc: 0, lv: 0, bq: 0 });
  return { data: ultima, subs, t, pct: t.cap - t.bq > 0 ? (t.oc / (t.cap - t.bq)) * 100 : null };
}
