import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Package, PackageOpen, X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Detalhe de cortes de um CD (Início → "% Corte"). Fonte: /api/cortes/resumo (relatórios de corte importados pelo
// robô importar_cortes.py + faturamento H77). Fracionado × fechado pelo pallet do cadastro (BAS × ALT); gráfico de
// caixas cortadas por dia empilhadas pela pré-análise com a linha do % de corte; itens mais cortados e recorrência.
// ---------------------------------------------------------------------------

export interface ResumoCorte {
  cd: number | null;
  inicio: string;
  fim: string;
  atualizadoEm: string | null;
  tipos: { tipo: "fracionado" | "fechado"; caixas: number; valor: number; faturamento: number; percentual: number | null }[];
  percentual: number | null;
  preAnalises: string[];
  dias: { data: string; porPreAnalise: Record<string, number>; caixas: number; faturamento: number | null; percentual: number | null }[];
  itens: { plu: string; descricao: string | null; qtd: number; valor: number; tipo: "fracionado" | "fechado" }[];
  recorrencia: { plu: string; descricao: string | null; dias: number; ocorrencias: number; qtd: number }[];
}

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
const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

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

/** Barras empilhadas por dia (caixas cortadas por pré-análise) + linha do % de corte no eixo da direita. */
function BarrasEmpilhadas({ r, cores }: { r: ResumoCorte; cores: Record<string, string> }) {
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
              <g key={d.data}>
                {r.preAnalises.map((p) => {
                  const v = d.porPreAnalise[p] || 0;
                  if (v <= 0) return null;
                  const y0 = y(acum), y1 = y(acum + v);
                  acum += v;
                  return (
                    <rect key={p} x={x} y={y1} width={bw} height={Math.max(1, y0 - y1)} fill={cores[p]}>
                      <title>{`${ddmm(d.data)} · ${p}: ${fmtQ(v)} cx`}</title>
                    </rect>
                  );
                })}
                {(!estreito || i % 3 === 0) && (
                  <text x={L + gw * i + gw / 2} y={H - 8} textAnchor="middle" fontSize={10.5} fill="currentColor" className="font-mono">
                    {estreito ? d.data.slice(8, 10) : ddmm(d.data)}
                  </text>
                )}
              </g>
            );
          })}
          <polyline points={pts.filter(Boolean).map((p) => `${p!.x},${p!.y}`).join(" ")} fill="none" stroke={COR_LINHA} strokeWidth={2.2} strokeLinejoin="round" />
          {pts.map((p, i) => p && (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={3} fill={COR_LINHA}>
                <title>{`${ddmm(p.d.data)} · % corte: ${fmtPctCorte(p.d.percentual)} (${fmtQ(p.d.caixas)} de ${fmtQ(p.d.faturamento)} cx faturadas)`}</title>
              </circle>
              {(!estreito || i % 3 === 0) && (
                <text x={p.x} y={p.y - 8} textAnchor="middle" fontSize={10} fontWeight={600} fill={COR_LINHA} className="font-mono">{fmtPctCorte(p.d.percentual)}</text>
              )}
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

function CartaoTipo({ t, icon: Icon, titulo }: { t?: ResumoCorte["tipos"][number]; icon: React.ComponentType<{ className?: string }>; titulo: string }) {
  const cor = corCorte(t?.percentual);
  return (
    <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5" style={{ borderLeft: `3px solid ${cor}` }}>
      <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <Icon className="h-4 w-4" />{titulo}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <div>
          <div className="font-mono text-2xl font-semibold tabular-nums" style={{ color: cor }}>{fmtPctCorte(t?.percentual)}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">% cortes / faturamento</div>
        </div>
        <div>
          <div className="font-mono text-2xl font-semibold tabular-nums">{fmtQ(t?.caixas)}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">caixas cortadas</div>
        </div>
        <div>
          <div className="font-mono text-2xl font-semibold tabular-nums">{fmtR(t?.valor)}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">valor cortado</div>
        </div>
      </div>
      <div className="mt-2 border-t border-slate-500/10 pt-2 text-xs text-slate-500 dark:text-slate-400">
        Faturamento (H77): <b className="font-mono text-slate-700 dark:text-slate-200">{fmtQ(t?.faturamento)}</b> cx
      </div>
    </div>
  );
}

const Tipo = ({ tipo }: { tipo: "fracionado" | "fechado" }) => (
  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${tipo === "fechado" ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : "bg-sky-500/15 text-sky-700 dark:text-sky-300"}`}>
    {tipo === "fechado" ? "Fechado" : "Fracionado"}
  </span>
);

const th = "sticky top-0 z-10 border-b border-slate-500/15 bg-white dark:bg-slate-900 px-2 py-2 font-semibold";

export function DetalheCorte({ cd, cidade, hojeIso, onClose }: { cd: string; cidade: string; hojeIso: string; onClose: () => void }) {
  const [inicio, setInicio] = useState(`${hojeIso.slice(0, 8)}01`);
  const [fim, setFim] = useState(hojeIso);
  const [r, setR] = useState<ResumoCorte | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const fechar = useRef<HTMLButtonElement>(null);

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

  useEffect(() => {
    if (!inicio || !fim) return;
    let vivo = true;
    setCarregando(true);
    (async () => {
      try {
        const resp = await apiFetch(`/api/cortes/resumo?cd=${cd}&inicio=${inicio}&fim=${fim}`);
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
  }, [cd, inicio, fim]);

  const cores: Record<string, string> = {};
  (r?.preAnalises || []).forEach((p, i) => (cores[p] = CORES[i % CORES.length]));
  const tipo = (t: "fracionado" | "fechado") => r?.tipos.find((x) => x.tipo === t);
  const semCortes = r && !r.itens.length;

  const atalho = (dias: number | "mes") => {
    const f = new Date(`${hojeIso}T12:00:00`);
    if (dias === "mes") { setInicio(`${hojeIso.slice(0, 8)}01`); setFim(hojeIso); return; }
    const i = new Date(f); i.setDate(f.getDate() - dias + 1);
    setInicio(isoLocal(i)); setFim(hojeIso);
  };

  const inp = "h-10 rounded-lg border border-slate-500/20 bg-white dark:bg-slate-900 px-2.5 font-mono text-sm";
  const lbl = "flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400";
  const btn = "h-10 rounded-lg bg-slate-500/10 px-3 text-sm font-semibold hover:bg-slate-500/20 cursor-pointer";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-950/45 px-4 py-[4vh] backdrop-blur-[2px]"
      role="dialog" aria-modal="true" aria-label="Cortes" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        className="w-full max-w-[1180px] overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-950 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="flex items-center gap-3 border-b border-slate-500/10 bg-white dark:bg-slate-900 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">Cortes de produtos</h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400">
              CD {cd} · {cidade} · {ddmm(inicio)} a {ddmm(fim)}
              {r?.percentual != null && <> · % corte no período <b style={{ color: corCorte(r.percentual) }}>{fmtPctCorte(r.percentual)}</b></>}
            </p>
          </div>
          <button ref={fechar} type="button" onClick={onClose} aria-label="Fechar"
            className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg bg-slate-500/10 hover:bg-slate-500/20 cursor-pointer"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3">
            <label className={lbl}>De<input type="date" className={inp} value={inicio} max={fim} onChange={(e) => setInicio(e.target.value)} /></label>
            <label className={lbl}>Até<input type="date" className={inp} value={fim} min={inicio} max={hojeIso} onChange={(e) => setFim(e.target.value)} /></label>
            <button type="button" className={btn} onClick={() => atalho("mes")}>Mês atual</button>
            <button type="button" className={btn} onClick={() => atalho(7)}>7 dias</button>
            <button type="button" className={btn} onClick={() => atalho(30)}>30 dias</button>
            {carregando && <span className="text-xs text-slate-500">carregando…</span>}
            {r?.atualizadoEm && (
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
                Importado em {new Date(r.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>

          {erro ? (
            <div className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{erro}</div>
          ) : !r ? (
            <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">Carregando cortes…</div>
          ) : semCortes ? (
            <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">CD {cd} sem cortes importados neste período.</div>
          ) : (
            <>
              <div className="grid gap-3 lg:grid-cols-2">
                <CartaoTipo t={tipo("fracionado")} icon={Package} titulo="Fracionado" />
                <CartaoTipo t={tipo("fechado")} icon={PackageOpen} titulo="Fechado" />
              </div>

              <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-bold uppercase tracking-wide">Caixas cortadas por dia e motivo · % de corte</h4>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                    {r.preAnalises.map((p) => (
                      <span key={p} className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: cores[p] }} />{p}</span>
                    ))}
                    <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4 rounded" style={{ background: COR_LINHA }} />% corte</span>
                  </div>
                </div>
                <BarrasEmpilhadas r={r} cores={cores} />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  % corte = caixas cortadas ÷ caixas faturadas (H77) no dia. Dias ainda sem faturamento (ex.: hoje) ficam sem a linha e fora do % do período.
                  Fechado = corte da quantidade de um pallet fechado do item (BAS × ALT do cadastro) ou múltiplo; o resto é fracionado.
                </p>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                  <h4 className="mb-2 text-[13px] font-bold uppercase tracking-wide">Itens mais cortados</h4>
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
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
                  <h4 className="mb-2 text-[13px] font-bold uppercase tracking-wide">Recorrência de cortes</h4>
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
