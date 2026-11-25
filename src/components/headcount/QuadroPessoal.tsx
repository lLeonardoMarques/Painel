import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Tags, X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Dimensionamento HC · Quadro de pessoal — API /api/headcount do backend gestao-ppcp.
// O quadro vem dos arquivos de cada CD (robô importar_quadro.py), já padronizado e classificado pela tabela de
// classificação (Atividade, Cargo Padrão, MOD/MOI, Produtivo). Só contagens: nenhum dado pessoal.
// ---------------------------------------------------------------------------

interface CdQuadro { cd: number; cdOrigem: string; referencia: string; arquivo: string; pessoas: number; calcula: boolean }
interface Grupo {
  cd: number; atividade: string | null; cargoPadrao: string | null; tipo: string | null; produtivo: boolean | null;
  categoria: string | null; turno: number | null; pessoas: number;
}
interface Resumo { mes: string | null; meses: string[]; cds: CdQuadro[]; grupos: Grupo[]; pessoas: number; pessoasSemClassificacao: number; combinacoesSemClassificacao: number }

type Dimensao = "cargoPadrao" | "atividade" | "categoria" | "turno";
const DIMENSOES: { v: Dimensao; t: string }[] = [
  { v: "cargoPadrao", t: "Cargo padrão" },
  { v: "atividade", t: "Atividade" },
  { v: "categoria", t: "Categoria" },
  { v: "turno", t: "Turno" },
];
const SEM = "Sem classificação";

const dataBR = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "—");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesBR = (s: string) => `${MESES[Number(s.slice(5, 7)) - 1]}/${s.slice(0, 4)}`;
const titulo = (s: string) => (s.length <= 3 ? s : s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
const rotulo = (g: Grupo, d: Dimensao) => {
  if (!g.atividade) return SEM;
  if (d === "turno") return g.turno ? `${g.turno}º turno` : "Sem turno";
  if (d === "categoria") return g.categoria ? titulo(g.categoria) : "Sem categoria";
  return (g[d] as string) || SEM;
};

interface Props {
  theme?: "light" | "dark";
  onPageChange?: (page: string) => void;
  podeClassificar?: boolean;
}

export default function QuadroPessoal({ theme = "dark", onPageChange, podeClassificar }: Props) {
  const isDark = theme === "dark";
  const [dados, setDados] = useState<Resumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [recarregar, setRecarregar] = useState(0);
  const [mes, setMes] = useState<string | null>(null); // null = último quadro carregado
  const [dim, setDim] = useState<Dimensao>("cargoPadrao");
  const [tipo, setTipo] = useState("");
  const [produtivo, setProdutivo] = useState("");
  const [soCalculo, setSoCalculo] = useState(true);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setCarregando(true);
      setErro(null);
      try {
        const r = await apiFetch(`/api/headcount/quadro/resumo${mes ? `?mes=${mes}` : ""}`);
        if (!r.ok) throw new Error(r.status === 403 ? "Faça login para ver o quadro." : `${r.status} ${r.statusText}`);
        const j = (await r.json()) as Resumo;
        if (!cancelado) setDados(j);
      } catch (e: any) {
        if (!cancelado) setErro(e.message);
      } finally {
        if (!cancelado) setCarregando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [recarregar, mes]);

  const cdsVisiveis = useMemo(() => (dados?.cds || []).filter((c) => !soCalculo || c.calcula), [dados, soCalculo]);
  const grupos = useMemo(() => {
    const cds = new Set(cdsVisiveis.map((c) => c.cd));
    return (dados?.grupos || []).filter((g) => cds.has(g.cd)
      && (!tipo || g.tipo === tipo)
      && (!produtivo || (produtivo === "sim") === !!g.produtivo));
  }, [dados, cdsVisiveis, tipo, produtivo]);

  // tabela: linha = valor da dimensão escolhida; coluna = CD
  const tabela = useMemo(() => {
    const linhas = new Map<string, Map<number, number>>();
    for (const g of grupos) {
      const k = rotulo(g, dim);
      if (!linhas.has(k)) linhas.set(k, new Map());
      const m = linhas.get(k)!;
      m.set(g.cd, (m.get(g.cd) || 0) + g.pessoas);
    }
    const total = (m: Map<number, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    return [...linhas.entries()]
      .map(([k, m]) => ({ k, m, total: total(m) }))
      .sort((a, b) => (a.k === SEM ? 1 : b.k === SEM ? -1 : b.total - a.total));
  }, [grupos, dim]);

  const totPorCd = (cd: number) => grupos.filter((g) => g.cd === cd).reduce((a, g) => a + g.pessoas, 0);
  const soma = (f: (g: Grupo) => boolean) => grupos.filter(f).reduce((a, g) => a + g.pessoas, 0);
  const total = soma(() => true);
  const semClassificacao = soma((g) => !g.atividade);

  const painel = "rounded-2xl bg-white/70 dark:bg-slate-900/60 p-5 sm:p-6 shadow-xs backdrop-blur-md transition-colors";
  const campo = "h-[38px] rounded-xl bg-slate-500/5 dark:bg-slate-500/10 hover:bg-slate-500/10 dark:hover:bg-slate-500/15 px-3.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400 border-0 cursor-pointer";
  const rot = "mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300";
  const btn = "inline-flex h-9 items-center gap-2 rounded-xl bg-slate-500/10 hover:bg-slate-500/15 text-slate-700 dark:text-slate-200 px-3.5 text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors";
  const th = "px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 select-none";
  const optCls = isDark ? "bg-slate-900 text-slate-100" : "";
  const kpi = (t: string, v: number, nota?: string, cor?: string) => (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">{t}</span>
      <span className={`text-2xl font-semibold tabular-nums ${cor || "text-slate-900 dark:text-slate-100"}`}>{v.toLocaleString("pt-BR")}</span>
      {nota && <span className="text-xs text-slate-500 dark:text-slate-400">{nota}</span>}
    </div>
  );

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 text-slate-900 dark:text-slate-100">
      <div className="max-w-[1760px] mx-auto w-full space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Dimensionamento HC</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Quadro de pessoal</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Pessoas por CD a partir dos arquivos de quadro, já padronizados e classificados.</p>
          </div>
          <div className="flex items-end gap-2">
          {dados && dados.meses.length > 0 && (
            <div>
              <label htmlFor="hc-mes" className={rot}>Quadro do mês</label>
              <select id="hc-mes" value={dados.mes || ""} onChange={(e) => setMes(e.target.value)} className={campo}>
                {dados.meses.map((m) => <option key={m} value={m} className={optCls}>{mesBR(m)}</option>)}
              </select>
            </div>
          )}
          <button type="button" className={btn} onClick={() => setRecarregar((n) => n + 1)} disabled={carregando}>
            <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} /> Atualizar
          </button>
          </div>
        </header>

        {erro && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            <span>Erro: {erro}</span>
            <button type="button" onClick={() => setErro(null)} aria-label="Fechar" className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {dados && !dados.cds.length && (
          <section className={painel}>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nenhum quadro importado ainda. Rode o robô <span className="font-mono">importar_quadro.py</span> na pasta Quadro para carregar os arquivos dos CDs.
            </p>
          </section>
        )}

        {dados && dados.cds.length > 0 && (
          <>
            <section className={`grid grid-cols-2 gap-4 md:grid-cols-5 ${painel}`}>
              {kpi("Pessoas", total, soCalculo ? "nos CDs do dimensionamento" : "todos os CDs")}
              {kpi("MOD", soma((g) => g.tipo === "MOD"))}
              {kpi("MOI", soma((g) => g.tipo === "MOI"))}
              {kpi("Produtivos", soma((g) => !!g.produtivo), "entram no cálculo por atividade")}
              {kpi("Sem classificação", semClassificacao, semClassificacao ? "cargo sem regra" : "tudo classificado",
                semClassificacao ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400")}
            </section>

            {semClassificacao > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                <span>{semClassificacao} pessoa(s) com cargo, setor e função sem classificação. Elas aparecem como "{SEM}".</span>
                {podeClassificar && (
                  <button type="button" className={btn} onClick={() => onPageChange?.("headcount/classificacao")}>
                    <Tags className="h-3.5 w-3.5" /> Classificar
                  </button>
                )}
              </div>
            )}

            <section className={painel}>
              <div className="mb-4 flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="hc-dim" className={rot}>Agrupar por</label>
                  <select id="hc-dim" value={dim} onChange={(e) => setDim(e.target.value as Dimensao)} className={campo}>
                    {DIMENSOES.map((d) => <option key={d.v} value={d.v} className={optCls}>{d.t}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="hc-tipo" className={rot}>Tipo</label>
                  <select id="hc-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>
                    <option value="" className={optCls}>MOD e MOI</option>
                    <option value="MOD" className={optCls}>MOD</option>
                    <option value="MOI" className={optCls}>MOI</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="hc-prod" className={rot}>Produtivo</label>
                  <select id="hc-prod" value={produtivo} onChange={(e) => setProdutivo(e.target.value)} className={campo}>
                    <option value="" className={optCls}>Todos</option>
                    <option value="sim" className={optCls}>Só produtivos</option>
                    <option value="nao" className={optCls}>Não produtivos</option>
                  </select>
                </div>
                <label className="flex h-[38px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <input type="checkbox" checked={soCalculo} onChange={(e) => setSoCalculo(e.target.checked)} className="h-4 w-4 accent-blue-600" />
                  Só CDs do dimensionamento
                </label>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-xs tabular-nums border-separate border-spacing-y-1">
                  <thead>
                    <tr>
                      <th className={`${th} text-left rounded-l-xl`}>{DIMENSOES.find((d) => d.v === dim)?.t}</th>
                      {cdsVisiveis.map((c) => <th key={c.cd} className={`${th} text-right`}>{c.cd}</th>)}
                      <th className={`${th} text-right rounded-r-xl`}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabela.map((l) => (
                      <tr key={l.k} className={`${l.k === SEM ? "bg-amber-500/10" : "bg-slate-500/[0.03] dark:bg-slate-500/[0.06]"} hover:bg-slate-500/[0.08]`}>
                        <td className={`px-3 py-2 rounded-l-xl font-medium ${l.k === SEM ? "text-amber-700 dark:text-amber-300" : ""}`}>{l.k}</td>
                        {cdsVisiveis.map((c) => (
                          <td key={c.cd} className="px-3 py-2 text-right font-mono">
                            {l.m.get(c.cd) ? l.m.get(c.cd)!.toLocaleString("pt-BR") : <span className="text-slate-400">·</span>}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right font-mono font-semibold rounded-r-xl">{l.total.toLocaleString("pt-BR")}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="px-3 py-2.5 font-semibold">Total</td>
                      {cdsVisiveis.map((c) => <td key={c.cd} className="px-3 py-2.5 text-right font-mono font-semibold">{totPorCd(c.cd).toLocaleString("pt-BR")}</td>)}
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">{total.toLocaleString("pt-BR")}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <section className={painel}>
              <h2 className="mb-3 text-sm font-semibold">Arquivos carregados</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs border-separate border-spacing-y-1">
                  <thead>
                    <tr>
                      {["CD", "Código no arquivo", "Arquivo", "Data do arquivo", "Pessoas", ""].map((t, i) => (
                        <th key={i} className={`${th} ${i === 4 ? "text-right" : "text-left"}`}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dados.cds.map((c) => (
                      <tr key={c.cd} className="bg-slate-500/[0.03] dark:bg-slate-500/[0.06]">
                        <td className="px-3 py-2 rounded-l-xl font-mono font-medium">{c.cd}</td>
                        <td className="px-3 py-2 font-mono text-slate-500">{c.cdOrigem}</td>
                        <td className="px-3 py-2">{c.arquivo}</td>
                        <td className="px-3 py-2 font-mono">{dataBR(c.referencia)}</td>
                        <td className="px-3 py-2 text-right font-mono">{c.pessoas.toLocaleString("pt-BR")}</td>
                        <td className="px-3 py-2 rounded-r-xl">
                          {!c.calcula && <span className="rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-semibold text-slate-500">fora do dimensionamento</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
