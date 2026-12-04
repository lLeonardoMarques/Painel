import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Detalhe de cortes de um CD no mês atual (Início → "% Corte"). Fonte: /api/cortes/resumo (relatórios de corte
// importados pelo robô importar_cortes.py + faturamento H77). Filtros: tipo (fracionado / fechado pelo pallet do
// cadastro, BAS × ALT), pré-análise e dia (clique no gráfico). O gráfico mostra o mês com o tipo e a pré-análise
// filtrados; os números e as tabelas seguem também o dia escolhido.
// ---------------------------------------------------------------------------

type TipoCorte = "fracionado" | "fechado";

interface Totais { tipo: string; caixas: number; valor: number; faturamento: number; percentual: number | null }

export interface ResumoCorte {
  cd: number | null;
  inicio: string;
  fim: string;
  dia: string | null;
  atualizadoEm: string | null;
  total: Totais;
  tipos: Totais[];
  preAnalises: string[];
  opcoesPreAnalise: string[];
  dias: { data: string; porPreAnalise: Record<string, number>; caixas: number; faturamento: number | null; percentual: number | null }[];
  itens: { plu: string; descricao: string | null; qtd: number; valor: number; tipo: TipoCorte }[];
  recorrencia: { plu: string; descricao: string | null; dias: number; ocorrencias: number; qtd: number }[];
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const CORES = ["#3b82f6", "#f59e0b", "#8b5cf6", "#10b981", "#ef4444", "#64748b", "#0ea5e9", "#ec4899"];
const COR_LINHA = "#e11d48";

const fmtQ = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) < 100 && v % 1 ? 1 : 0 });
const fmtR = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** fração (0,032) → "3,20%" */
export const fmtPctCorte = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
/** Faixas do % de corte: até 3% verde, de 3% a 5% amarelo, 5% ou mais vermelho. */
export const corCorte = (v: number | null | undefined) => (v == null ? "#94a3b8" : v >= 0.05 ? "#ef4444" : v >= 0.03 ? "#f59e0b" : "#10b981");
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function useLargura<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    setW(ref.current.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const passoBonito = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1e-9)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
const rotulo = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k`.replace(".", ",") : fmtQ(v));

/**
 * Barras empilhadas por dia (caixas cortadas por pré-análise) + linha do % de corte no eixo da direita.
 * Clicar num dia escolhe (ou tira) o filtro do dia; o dia escolhido fica em destaque.
 */
function BarrasEmpilhadas({ r, cores, dia, onDia }: { r: ResumoCorte; cores: Record<string, string>; dia: string | null; onDia: (d: string) => void }) {
  const [ref, W] = useLargura<HTMLDivElement>();
  const H = 320;
  const estreito = W < 560;
  const L = estreito ? 36 : 48, R = estreito ? 40 : 52, T = 18, B = 28;
  const iw = Math.max(1, W - L - R), ih = H - T - B, n = Math.max(1, r.dias.length);
  const maxCx = Math.max(1, ...r.dias.map((d) => d.caixas));
  const passo = passoBonito((maxCx * 1.08) / 4);
  const ymax = passo * Math.ceil((maxCx * 1.08) / passo);
  const pcts = r.dias.map((d) => d.percentual).filter((v): v is number => v != null);
  const passoP = passoBonito((Math.max(0.001, ...pcts) * 1.15) / 4);
  const pmax = passoP * 4;
  const y = (v: number) => T + ih - (v / ymax) * ih;
  const yp = (v: number) => T + ih - (Math.min(v, pmax) / pmax) * ih;
  const gw = iw / n, bw = Math.max(3, Math.min(42, gw * 0.62));
  const grades = [0, 1, 2, 3, 4].map((k) => k * (ymax / 4));
  const pts = r.dias.map((d, i) => (d.percentual == null ? null : { x: L + gw * i + gw / 2, y: yp(d.percentual), d }));
  const apagado = (data: string) => (dia && dia !== data ? 0.3 : 1);
  return (
    <div ref={ref} className="relative h-[320px] w-full text-slate-500 dark:text-slate-400">
      {W > 0 && (
        <svg width={W} height={H} className="absolute inset-0">
          {grades.map((v, k) => (
            <g key={k}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={0.15} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="currentColor" className="font-mono">{rotulo(v)}</text>
              <text x={W - R + 6} y={y(v) + 4} fontSize={11} fill={COR_LINHA} className="font-mono">
                {((passoP * k) * 100).toLocaleString("pt-BR", { maximumFractionDigits: passoP * 100 < 1 ? 1 : 0 })}%
              </text>
            </g>
          ))}
          {r.dias.map((d, i) => {
            let acum = 0;
            const x = L + gw * i + (gw - bw) / 2;
            return (
              <g key={d.data} opacity={apagado(d.data)}>
                {dia === d.data && <rect x={L + gw * i + 1} y={T} width={gw - 2} height={ih} rx={4} fill="#3b82f6" opacity={0.08} />}
                {r.preAnalises.map((p) => {
                  const v = d.porPreAnalise[p] || 0;
                  if (v <= 0) return null;
                  const y0 = y(acum), y1 = y(acum + v);
                  acum += v;
                  return <rect key={p} x={x} y={y1} width={bw} height={Math.max(1, y0 - y1)} fill={cores[p]} />;
                })}
                {(!estreito || i % 3 === 0 || dia === d.data) && (
                  <text x={L + gw * i + gw / 2} y={H - 8} textAnchor="middle" fontSize={10.5} fill="currentColor"
                    fontWeight={dia === d.data ? 700 : 400} className="font-mono">
                    {estreito ? d.data.slice(8, 10) : ddmm(d.data)}
                  </text>
                )}
              </g>
            );
          })}
          <polyline points={pts.filter(Boolean).map((p) => `${p!.x},${p!.y}`).join(" ")} fill="none" stroke={COR_LINHA} strokeWidth={2.2}
            strokeLinejoin="round" opacity={dia ? 0.45 : 1} />
          {pts.map((p, i) => p && (
            <g key={i} opacity={apagado(p.d.data)}>
              <circle cx={p.x} cy={p.y} r={3} fill={COR_LINHA} />
              {(!estreito || i % 3 === 0 || dia === p.d.data) && (
                <text x={p.x} y={p.y - 8} textAnchor="middle" fontSize={10} fontWeight={600} fill={COR_LINHA} className="font-mono">{fmtPctCorte(p.d.percentual)}</text>
              )}
            </g>
          ))}
          {/* área de clique de cada dia (coluna inteira) */}
          {r.dias.map((d, i) => (
            <rect key={`c${d.data}`} x={L + gw * i} y={T} width={gw} height={ih + B} fill="transparent" className="cursor-pointer" onClick={() => onDia(d.data)}>
              <title>
                {`${ddmm(d.data)} · ${fmtQ(d.caixas)} cx cortadas` +
                  r.preAnalises.filter((p) => d.porPreAnalise[p]).map((p) => `\n${p}: ${fmtQ(d.porPreAnalise[p])}`).join("") +
                  (d.percentual != null ? `\n% corte: ${fmtPctCorte(d.percentual)} (de ${fmtQ(d.faturamento)} cx faturadas)` : "") +
                  `\n${dia === d.data ? "Clique para ver o mês" : "Clique para filtrar este dia"}`}
              </title>
            </rect>
          ))}
        </svg>
      )}
    </div>
  );
}

const Tipo = ({ tipo }: { tipo: TipoCorte }) => (
  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${tipo === "fechado" ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : "bg-sky-500/15 text-sky-700 dark:text-sky-300"}`}>
    {tipo === "fechado" ? "Fechado" : "Fracionado"}
  </span>
);

const th = "sticky top-0 z-10 border-b border-slate-500/15 bg-white dark:bg-slate-900 px-2 py-2 font-semibold";

export function DetalheCorte({ cd, cidade, hojeIso, onClose }: { cd: string; cidade: string; hojeIso: string; onClose: () => void }) {
  const [tipo, setTipo] = useState<"" | TipoCorte>("");
  const [pre, setPre] = useState("");
  const [dia, setDia] = useState<string | null>(null);
  const [r, setR] = useState<ResumoCorte | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const fechar = useRef<HTMLButtonElement>(null);
  const ano = Number(hojeIso.slice(0, 4)), mes = Number(hojeIso.slice(5, 7)) - 1;

  useEffect(() => {
    fechar.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  // período fixo: mês atual (padrão da API)
  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    const q = new URLSearchParams({ cd });
    if (tipo) q.set("tipo", tipo);
    if (pre) q.set("preAnalise", pre);
    if (dia) q.set("dia", dia);
    (async () => {
      try {
        const resp = await apiFetch(`/api/cortes/resumo?${q}`);
        if (!resp.ok) throw new Error(`${resp.status}`);
        const dados = await resp.json();
        if (vivo) { setR(dados); setErro(null); }
      } catch (e: any) {
        if (vivo) setErro(`Não consegui carregar os cortes (${e.message}).`);
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => { vivo = false; };
  }, [cd, tipo, pre, dia]);

  // cor fixa por pré-análise (pela lista completa), para não trocar de cor ao filtrar
  const cores: Record<string, string> = {};
  (r?.opcoesPreAnalise || []).forEach((p, i) => (cores[p] = CORES[i % CORES.length]));
  const t = r?.total;
  const filtrado = !!(tipo || pre || dia);
  const escopo = dia ? `dia ${ddmm(dia)}` : `${MESES[mes]}/${ano}`;

  const sel = "h-10 min-w-[170px] rounded-lg border border-slate-500/20 bg-white dark:bg-slate-900 px-2.5 text-sm";
  const lbl = "flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400";
  const kpi = (rotuloKpi: string, valor: string, cor?: string) => (
    <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5 text-center" style={cor ? { borderLeft: `3px solid ${cor}` } : undefined}>
      <div className="font-mono text-2xl font-semibold tabular-nums" style={cor ? { color: cor } : undefined}>{valor}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{rotuloKpi}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-950/45 px-4 py-[4vh] backdrop-blur-[2px]"
      role="dialog" aria-modal="true" aria-label="Cortes" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        className="w-full max-w-[1180px] overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-950 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="flex items-center gap-3 border-b border-slate-500/10 bg-white dark:bg-slate-900 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">Cortes de produtos</h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400">
              CD {cd} · {cidade} · {MESES[mes]}/{ano}
              {r?.atualizadoEm && <> · importado em {new Date(r.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</>}
            </p>
          </div>
          <button ref={fechar} type="button" onClick={onClose} aria-label="Fechar"
            className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg bg-slate-500/10 hover:bg-slate-500/20 cursor-pointer"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3">
            <label className={lbl}>Tipo
              <select className={sel} value={tipo} onChange={(e) => setTipo(e.target.value as "" | TipoCorte)}>
                <option value="">Fracionado + fechado</option>
                <option value="fracionado">Fracionado</option>
                <option value="fechado">Fechado</option>
              </select>
            </label>
            <label className={lbl}>Pré-análise
              <select className={sel} value={pre} onChange={(e) => setPre(e.target.value)}>
                <option value="">Todas</option>
                {(r?.opcoesPreAnalise || []).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            {dia && (
              <span className={lbl}>Dia
                <button type="button" onClick={() => setDia(null)} title="Tirar o filtro do dia"
                  className="flex h-10 items-center gap-2 rounded-lg bg-blue-500/10 px-3 font-mono text-sm font-semibold normal-case tracking-normal text-blue-700 hover:bg-blue-500/20 dark:text-blue-300 cursor-pointer">
                  {ddmm(dia)} <X className="h-4 w-4" />
                </button>
              </span>
            )}
            <button type="button" onClick={() => { setTipo(""); setPre(""); setDia(null); }} disabled={!filtrado}
              className="h-10 rounded-lg bg-slate-500/10 px-3 text-sm font-semibold hover:bg-slate-500/20 disabled:opacity-50 cursor-pointer disabled:cursor-default">Limpar filtros</button>
            {carregando && <span className="pb-2.5 text-xs text-slate-500">carregando…</span>}
          </div>

          {erro ? (
            <div className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{erro}</div>
          ) : !r ? (
            <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">Carregando cortes…</div>
          ) : !r.opcoesPreAnalise.length ? (
            <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">CD {cd} sem cortes importados neste mês.</div>
          ) : (
            <>
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))]">
                {kpi(`% cortes / faturamento · ${escopo}`, fmtPctCorte(t?.percentual), corCorte(t?.percentual))}
                {kpi(`caixas cortadas · ${escopo}`, fmtQ(t?.caixas))}
                {kpi(`valor cortado · ${escopo}`, fmtR(t?.valor))}
                {kpi(`caixas faturadas (H77) · ${escopo}`, fmtQ(t?.faturamento))}
              </div>

              <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-bold uppercase tracking-wide">Caixas cortadas por dia e pré-análise · % de corte</h4>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                    {r.preAnalises.map((p) => (
                      <span key={p} className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: cores[p] }} />{p}</span>
                    ))}
                    <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4 rounded" style={{ background: COR_LINHA }} />% corte</span>
                  </div>
                </div>
                {r.dias.length ? (
                  <BarrasEmpilhadas r={r} cores={cores} dia={dia} onDia={(d) => setDia(dia === d ? null : d)} />
                ) : (
                  <div className="p-10 text-center text-sm text-slate-500">Nenhum corte com esses filtros no mês.</div>
                )}
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Clique num dia para filtrar só ele; clique de novo para voltar ao mês. % corte = caixas cortadas ÷ caixas faturadas (H77) do mesmo tipo;
                  dias ainda sem faturamento (ex.: hoje) ficam sem a linha e fora do % do mês. Fechado = corte da quantidade de um pallet fechado do
                  item (BAS × ALT do cadastro) ou múltiplo; o resto é fracionado.
                </p>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                  <h4 className="mb-2 text-[13px] font-bold uppercase tracking-wide">Itens mais cortados · {escopo}</h4>
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-[13px] tabular-nums">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400">
                          <th className={`${th} text-left`}>PLU · Descrição</th>
                          <th className={`${th} text-right`}>Qtd cortada</th>
                          <th className={`${th} text-right`}>Valor</th>
                          <th className={`${th} text-center`}>Tipo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.itens.map((it) => (
                          <tr key={`${it.plu}-${it.tipo}`} className="border-b border-slate-500/10 hover:bg-slate-500/5">
                            <td className="px-2 py-1.5"><span className="font-mono text-slate-500">{it.plu}</span> · {it.descricao || "—"}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtQ(it.qtd)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtR(it.valor)}</td>
                            <td className="px-2 py-1.5 text-center"><Tipo tipo={it.tipo} /></td>
                          </tr>
                        ))}
                        {!r.itens.length && <tr><td colSpan={4} className="px-2 py-6 text-center text-slate-500">Sem cortes.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                  <h4 className="mb-2 text-[13px] font-bold uppercase tracking-wide">Recorrência de cortes · {escopo}</h4>
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-[13px] tabular-nums">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400">
                          <th className={`${th} text-left`}>PLU · Descrição</th>
                          <th className={`${th} text-right`} title="Dias diferentes com corte do item">Dias ▾</th>
                          <th className={`${th} text-right`} title="Linhas de corte (lojas/pedidos)">Ocorrências</th>
                          <th className={`${th} text-right`}>Qtd</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.recorrencia.map((it) => (
                          <tr key={it.plu} className="border-b border-slate-500/10 hover:bg-slate-500/5">
                            <td className="px-2 py-1.5"><span className="font-mono text-slate-500">{it.plu}</span> · {it.descricao || "—"}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-semibold">{it.dias}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtQ(it.ocorrencias)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtQ(it.qtd)}</td>
                          </tr>
                        ))}
                        {!r.recorrencia.length && <tr><td colSpan={4} className="px-2 py-6 text-center text-slate-500">Sem cortes.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
