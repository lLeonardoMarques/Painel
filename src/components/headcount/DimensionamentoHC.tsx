import React, { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Dimensionamento HC · Projeção × quadro — API /api/headcount/dimensionamento do backend gestao-ppcp.
// Demanda = capacidade dos CDs (veículos inbound + remunerados, caixas fracionadas e fechadas) do mês;
// premissas e produtividade (medição de 2 meses antes) da tela Premissas; quadro = último carregado até o mês,
// só quem está classificado como produtivo.
// ---------------------------------------------------------------------------

interface Processo { processo: string; cargaDia: number | null; produtividade: number | null; mesMedicao: string | null; horas: number | null }
interface Calculo {
  cargo: string; processos: Processo[]; horasDia: number | null; jornada: number | null; pessoas: number | null;
  absenteismo: number | null; ferias: number | null; hc: number | null; faltando: string[];
}
interface Categoria { categoria: string; veiculos: number; remunerados: number; caixasFracionadas: number; caixasFechadas: number; palletsDia: number | null; cargos: Calculo[] }
interface Comparativo { cargo: string; necessario: number | null; quadro: number; diferenca: number | null }
interface CdDim { cd: number; mesQuadro: string | null; comparativo: Comparativo[]; categorias: Categoria[] }
interface Resultado { mes: string; meses: string[]; defasagemProdutividadeMeses: number; cds: CdDim[] }

const CARGOS = [
  { v: "CONFERENTE", t: "Conferente de recebimento" },
  { v: "SEPARADOR", t: "Operador de separação" },
  { v: "EMPILHADEIRA", t: "Operador de empilhadeira" },
];
const PROCESSO: Record<string, { t: string; u: string }> = {
  RECEBIMENTO: { t: "Recebimento", u: "pallets" },
  SEPARACAO: { t: "Separação", u: "caixas" },
  ARMAZENAGEM: { t: "Armazenagem", u: "pallets" },
  RESSUPRIMENTO: { t: "Ressuprimento", u: "pallets" },
  PALLET_FECHADO: { t: "Pallet fechado", u: "pallets" },
};
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesBR = (s?: string | null) => (s ? `${MESES[Number(s.slice(5, 7)) - 1]}/${s.slice(0, 4)}` : "—");
const n = (v: number | null | undefined, casas = 1) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
/** Projeção em pessoas inteiras. */
const inteiro = (v: number | null | undefined) => (v == null ? null : Math.round(v));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

interface Props {
  theme?: "light" | "dark";
}

export default function DimensionamentoHC({ theme = "dark" }: Props) {
  const isDark = theme === "dark";
  const [dados, setDados] = useState<Resultado | null>(null);
  const [mes, setMes] = useState<string | null>(null); // null = próximo mês
  const [aberto, setAberto] = useState<Set<number>>(new Set());
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [recarregar, setRecarregar] = useState(0);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setCarregando(true);
      setErro(null);
      try {
        const r = await apiFetch(`/api/headcount/dimensionamento${mes ? `?mes=${mes}` : ""}`);
        if (!r.ok) throw new Error(r.status === 403 ? "Faça login para ver o dimensionamento." : `${r.status} ${r.statusText}`);
        const j = (await r.json()) as Resultado;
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
  }, [mes, recarregar]);

  const totais = useMemo(() => CARGOS.map((c) => {
    let projecao = 0, quadro = 0, incompleto = false;
    for (const cd of dados?.cds || []) {
      const x = cd.comparativo.find((k) => k.cargo === c.v);
      if (!x) continue;
      quadro += x.quadro;
      if (x.necessario == null) incompleto = true;
      else projecao += inteiro(x.necessario)!;
    }
    return { ...c, projecao, quadro, incompleto };
  }), [dados]);

  const alternar = (cd: number) => setAberto((s) => {
    const novo = new Set(s);
    if (novo.has(cd)) novo.delete(cd);
    else novo.add(cd);
    return novo;
  });

  const painel = "rounded-2xl bg-white/70 dark:bg-slate-900/60 p-5 sm:p-6 shadow-xs backdrop-blur-md transition-colors";
  const campo = "h-[38px] rounded-xl bg-slate-500/5 dark:bg-slate-500/10 hover:bg-slate-500/10 dark:hover:bg-slate-500/15 px-3.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400 border-0 cursor-pointer";
  const rot = "mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300";
  const btn = "inline-flex h-9 items-center gap-2 rounded-xl bg-slate-500/10 hover:bg-slate-500/15 text-slate-700 dark:text-slate-200 px-3.5 text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors";
  const th = "px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 select-none";
  const optCls = isDark ? "bg-slate-900 text-slate-100" : "";
  // diferença = quadro − projeção: projeção maior que o quadro fica verde; menor, vermelho
  const corDif = (d: number | null) =>
    d == null ? "text-slate-400" : d < -0.5 ? "text-emerald-600 dark:text-emerald-400" : d > 0.5 ? "text-red-600 dark:text-red-400" : "text-slate-600 dark:text-slate-300";
  const sinal = (d: number | null) => (d == null ? "—" : `${d > 0 ? "+" : ""}${n(d, 0)}`);

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 text-slate-900 dark:text-slate-100">
      <div className="max-w-[1760px] mx-auto w-full space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Dimensionamento HC</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Projeção × quadro</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Projeção de pessoas pela capacidade do mês, comparada com o quadro produtivo.
              {dados && ` Produtividade medida em ${mesBR(addMes(dados.mes, -dados.defasagemProdutividadeMeses))}.`}
            </p>
          </div>
          <div className="flex items-end gap-2">
            {dados && dados.meses.length > 0 && (
              <div>
                <label htmlFor="hc-dim-mes" className={rot}>Mês</label>
                <select id="hc-dim-mes" value={dados.mes} onChange={(e) => setMes(e.target.value)} className={campo}>
                  {!dados.meses.includes(dados.mes) && <option value={dados.mes} className={optCls}>{mesBR(dados.mes)}</option>}
                  {dados.meses.map((m) => <option key={m} value={m} className={optCls}>{mesBR(m)}</option>)}
                </select>
              </div>
            )}
            <button type="button" className={btn} onClick={() => setRecarregar((x) => x + 1)} disabled={carregando} aria-label="Atualizar">
              <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} />
            </button>
          </div>
        </header>

        {erro && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            <span>Erro: {erro}</span>
            <button type="button" onClick={() => setErro(null)} aria-label="Fechar" className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {dados && (
          <>
            <section className="grid gap-4 md:grid-cols-3">
              {totais.map((t) => {
                const dif = t.quadro - t.projecao;
                return (
                  <div key={t.v} className={painel}>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">{t.t}</p>
                    <div className="mt-2 flex items-baseline gap-4 tabular-nums">
                      <div><span className="text-2xl font-semibold">{n(t.projecao, 0)}</span><span className="ml-1 text-xs text-slate-500">projeção</span></div>
                      <div><span className="text-2xl font-semibold">{t.quadro.toLocaleString("pt-BR")}</span><span className="ml-1 text-xs text-slate-500">no quadro</span></div>
                    </div>
                    <p className={`mt-1 text-sm font-semibold ${corDif(dif)}`}>
                      {dif < -0.5 ? `Faltam ${n(-dif, 0)}` : dif > 0.5 ? `Sobram ${n(dif, 0)}` : "Equilibrado"}
                      {t.incompleto && <span className="ml-2 text-xs font-medium text-amber-600 dark:text-amber-400">(há CD sem premissa)</span>}
                    </p>
                  </div>
                );
              })}
            </section>

            <section className={painel}>
              {!dados.cds.length ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">Sem capacidade lançada para {mesBR(dados.mes)}.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1100px] text-xs tabular-nums border-separate border-spacing-y-1">
                    <thead>
                      <tr>
                        <th className={`${th} text-left`} rowSpan={2}>CD</th>
                        <th className={`${th} text-left`} rowSpan={2}>Quadro de</th>
                        {CARGOS.map((c) => <th key={c.v} className={`${th} text-center`} colSpan={3}>{c.t}</th>)}
                      </tr>
                      <tr>
                        {CARGOS.map((c) => (
                          <Fragment key={c.v}>
                            <th className={`${th} text-right`}>Projeção</th>
                            <th className={`${th} text-right`}>Quadro</th>
                            <th className={`${th} text-right`}>Diferença</th>
                          </Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {dados.cds.map((cd) => (
                        <Fragment key={cd.cd}>
                          <tr className="bg-slate-500/[0.03] dark:bg-slate-500/[0.06] hover:bg-slate-500/[0.08] cursor-pointer" onClick={() => alternar(cd.cd)}>
                            <td className="px-2.5 py-2 rounded-l-xl font-mono font-semibold whitespace-nowrap">
                              {aberto.has(cd.cd) ? <ChevronDown className="mr-1 inline h-3.5 w-3.5" /> : <ChevronRight className="mr-1 inline h-3.5 w-3.5" />}
                              {cd.cd}
                            </td>
                            <td className="px-2.5 py-2 text-slate-500">{cd.mesQuadro ? mesBR(cd.mesQuadro) : <span className="text-amber-600">sem quadro</span>}</td>
                            {CARGOS.map((c, i) => {
                              const x = cd.comparativo.find((k) => k.cargo === c.v)!;
                              const projecao = inteiro(x.necessario);
                              const diferenca = projecao == null ? null : x.quadro - projecao;
                              return (
                                <Fragment key={c.v}>
                                  <td className="px-2.5 py-2 text-right font-mono">{x.necessario == null ? <span className="text-amber-600" title="Falta premissa: abra o CD">falta premissa</span> : n(projecao, 0)}</td>
                                  <td className="px-2.5 py-2 text-right font-mono">{x.quadro}</td>
                                  <td className={`px-2.5 py-2 text-right font-mono font-semibold ${corDif(diferenca)} ${i === CARGOS.length - 1 ? "rounded-r-xl" : ""}`}>{sinal(diferenca)}</td>
                                </Fragment>
                              );
                            })}
                          </tr>
                          {aberto.has(cd.cd) && (
                            <tr>
                              <td colSpan={2 + CARGOS.length * 3} className="px-2 pb-3">
                                <Detalhe cd={cd} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Carga do dia = total do mês na capacidade ÷ dias trabalhados. Horas = carga ÷ produtividade;
                pessoas = horas ÷ jornada; projeção = pessoas ÷ (1 − absenteísmo − férias), arredondada. Empilhadeira soma armazenagem
                (pallets recebidos), ressuprimento (caixas fracionadas ÷ caixas por pallet) e pallet fechado (caixas fechadas ÷
                caixas por pallet). Quadro: último carregado até o mês, só quem está classificado como produtivo
                (Conferente Recebimento, Operador de CD Separação, Operador de Empilhadeira).
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function addMes(iso: string, k: number) {
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + k, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Memória de cálculo de um CD, por categoria e cargo. */
function Detalhe({ cd }: { cd: CdDim }) {
  const th = "px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400 text-right";
  return (
    <div className="space-y-3 rounded-xl bg-slate-500/[0.04] p-3">
      {cd.categorias.map((c) => (
        <div key={c.categoria}>
          <p className="mb-1 text-xs">
            <span className="font-semibold">{c.categoria}</span>
            <span className="ml-3 text-slate-500">
              no mês: {n(c.veiculos + c.remunerados, 0)} veículos{c.remunerados ? ` (${n(c.remunerados, 0)} remunerados)` : ""} ·{" "}
              {n(c.caixasFracionadas, 0)} cx fracionadas · {n(c.caixasFechadas, 0)} cx fechadas · {n(c.palletsDia)} pallets/dia
            </span>
          </p>
          <table className="w-full text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className={`${th} text-left`}>Cargo</th>
                <th className={`${th} text-left`}>Carga/dia ÷ produtividade (medição)</th>
                <th className={th}>Horas/dia</th>
                <th className={th}>Jornada</th>
                <th className={th}>Pessoas</th>
                <th className={th}>Absent.</th>
                <th className={th}>Férias</th>
                <th className={th}>Projeção</th>
              </tr>
            </thead>
            <tbody>
              {c.cargos.map((k) => (
                <tr key={k.cargo} className="border-t border-slate-500/10">
                  <td className="px-2 py-1.5">{CARGOS.find((x) => x.v === k.cargo)?.t}</td>
                  <td className="px-2 py-1.5">
                    {k.processos.map((p) => (
                      <div key={p.processo} className="font-mono">
                        <span className="font-sans text-slate-500">{PROCESSO[p.processo]?.t}:</span> {n(p.cargaDia)} {PROCESSO[p.processo]?.u}
                        {" ÷ "}{p.produtividade == null ? "—" : n(p.produtividade)}/h
                        {p.mesMedicao && <span className="font-sans text-slate-400"> ({mesBR(p.mesMedicao)})</span>}
                      </div>
                    ))}
                    {k.faltando.length > 0 && <div className="text-amber-600 dark:text-amber-400">Falta: {k.faltando.join(", ")}</div>}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono">{n(k.horasDia)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{n(k.jornada)} h</td>
                  <td className="px-2 py-1.5 text-right font-mono">{n(k.pessoas)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{pct(k.absenteismo)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{pct(k.ferias)}</td>
                  <td className="px-2 py-1.5 text-right font-mono font-semibold">{n(inteiro(k.hc), 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
