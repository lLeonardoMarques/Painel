import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Boxes, Gauge, Package, PackageOpen, Scissors, Truck, Users, Warehouse, X } from "lucide-react";
import { Capacidade } from "../../types";
import { apiFetch } from "../../services/api";
import { corCorte, fmtPctCorte } from "./DetalheCorte";

// ---------------------------------------------------------------------------
// Torre de controle da tela inicial: um cartão por CD com os números do dia; cada número abre o detalhamento
// do mês corrente (dia a dia). Fontes: /api/capacidades (capacidade, realizado e remunerado por dia e categoria),
// /api/resumo (ocupação de hoje), /api/ocupacao/historico (ocupação diária por subcategoria) e, no CD 1965,
// /api/sop/projecao (projeção da ocupação até o fim do mês).
// % Corte vem de /api/cortes/indicadores (detalhe em DetalheCorte.tsx). HC planejado e % Nível de serviço ainda
// não têm fonte.
// ---------------------------------------------------------------------------

export type Indicador = "veic" | "frac" | "fech" | "occ" | "corte";
type IconType = React.ComponentType<{ className?: string }>;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
export const fmtN = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : Math.round(v).toLocaleString("pt-BR"));
const fmtP = (v: number | null | undefined, casas = 1) =>
  v == null || !Number.isFinite(v) ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
const soma = (a: (number | null)[]) => a.reduce<number>((s, v) => s + (v ?? 0), 0);

// faixas da ocupação (iguais às do cartão): até 70% normal, de 71% a 89% atenção, 90% ou mais crítico
export const corOcupacaoHex = (p: number | null) => (p == null ? "#94a3b8" : p >= 90 ? "#ef4444" : p > 70 ? "#f59e0b" : "#10b981");
const COR = { cap: "#94a3b8", real: "#f59e0b", rem: "#3b82f6", acima: "#ef4444", linha: "#f59e0b", proj: "#f59e0b", ocup: "#3b82f6" };

// ------------------------------------------------------------------ cartão do CD

export interface DadosCartao {
  cd: string;
  cidade: string;
  status: { label: string; cor: string } | null;
  temDados: boolean;
  veiculos: number;
  remunerado: number;
  fracionadas: number;
  fechadas: number;
  ocupacao: number | null;
  livres: number | null;
  categorias: string[];
  /** % de corte do mês (fração) e caixas cortadas; null = CD sem cortes importados. */
  corte: { percentual: number | null; caixas: number } | null;
}

function Metrica({ icon: Icon, label, children, onClick, borda = true }: { icon: IconType; label: string; children: React.ReactNode; onClick?: () => void; borda?: boolean }) {
  const cls = `block w-full rounded-lg px-1.5 py-2.5 text-left ${borda ? "border-b border-slate-500/10" : ""}`;
  const conteudo = (
    <>
      <span className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        {label}
      </span>
      {children}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} cursor-pointer transition-colors hover:bg-slate-500/5 focus-visible:outline-2 focus-visible:outline-blue-500`}>
      {conteudo}
    </button>
  ) : (
    <div className={cls}>{conteudo}</div>
  );
}

const EmBreve = () => (
  <div className="mt-1 flex items-baseline gap-2">
    <span className="font-mono text-xl font-semibold text-slate-300 dark:text-slate-600">—</span>
    <span className="rounded bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">em breve</span>
  </div>
);

export function CartaoCd({ d, index, carregando, onAbrir, onVerCapacidades }: {
  d: DadosCartao; index: number; carregando: boolean; onAbrir: (k: Indicador) => void; onVerCapacidades: () => void;
}) {
  const valor = "mt-1 font-mono text-[21px] font-semibold leading-tight tabular-nums text-slate-900 dark:text-slate-100";
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05, duration: 0.25 }}
      className="flex flex-col gap-2.5" role="group" aria-label={`CD ${d.cd}`}>
      <div className="flex items-center gap-3 rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-3.5 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-500/10 text-slate-500 dark:text-slate-400">
          <Warehouse className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <h3 className="font-mono text-lg font-semibold leading-tight">CD {d.cd}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-slate-500 dark:text-slate-400">
            {d.status && (
              <>
                <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: d.status.cor }} />
                <b className="font-semibold" style={{ color: d.status.cor }}>{d.status.label}</b>
                <span>·</span>
              </>
            )}
            <span className="truncate">{d.cidade}</span>
          </p>
        </div>
      </div>

      <div className="flex flex-1 flex-col rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-3 pb-3 pt-1.5">
        {carregando ? (
          <div className="space-y-4 py-2 animate-pulse">
            {[0, 1, 2, 3].map((k) => (
              <div key={k}>
                <div className="h-3 w-24 rounded bg-slate-500/15" />
                <div className="mt-2 h-6 w-20 rounded bg-slate-500/15" />
              </div>
            ))}
          </div>
        ) : (
          <>
            <Metrica icon={Truck} label="Veículos inbound" onClick={() => onAbrir("veic")}>
              <div className={valor}>{d.temDados ? fmtN(d.veiculos + d.remunerado) : "—"}</div>
              {d.remunerado > 0 && <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">inclui {fmtN(d.remunerado)} remunerados</div>}
            </Metrica>
            <Metrica icon={Package} label="Caixas fracionadas" onClick={() => onAbrir("frac")}>
              <div className={valor}>{d.temDados ? fmtN(d.fracionadas) : "—"}</div>
            </Metrica>
            <Metrica icon={PackageOpen} label="Caixas fechadas" onClick={() => onAbrir("fech")}>
              <div className={valor}>{d.temDados ? fmtN(d.fechadas) : "—"}</div>
            </Metrica>
            <Metrica icon={Boxes} label="Ocupação" onClick={d.ocupacao != null ? () => onAbrir("occ") : undefined}>
              {d.ocupacao != null ? (
                <>
                  <div className={valor} style={{ color: corOcupacaoHex(d.ocupacao) }}>{fmtP(d.ocupacao)}</div>
                  <div className="my-1.5 h-[7px] overflow-hidden rounded-full bg-slate-500/15">
                    <motion.i initial={{ width: 0 }} animate={{ width: `${Math.min(100, d.ocupacao)}%` }} transition={{ delay: 0.2 + index * 0.05, duration: 0.6 }}
                      className="block h-full rounded-full" style={{ background: corOcupacaoHex(d.ocupacao) }} />
                  </div>
                  {d.livres != null && <div className="text-xs text-slate-500 dark:text-slate-400">{fmtN(d.livres)} posições livres</div>}
                </>
              ) : (
                <div className={`${valor} !text-slate-300 dark:!text-slate-600`}>—</div>
              )}
            </Metrica>
            <Metrica icon={Scissors} label="% Corte no mês" onClick={d.corte ? () => onAbrir("corte") : undefined}>
              {d.corte ? (
                <>
                  <div className={valor} style={{ color: corCorte(d.corte.percentual) }}>{fmtPctCorte(d.corte.percentual)}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{fmtN(d.corte.caixas)} caixas cortadas</div>
                </>
              ) : (
                <div className={`${valor} !text-slate-300 dark:!text-slate-600`}>—</div>
              )}
            </Metrica>
            {/* <div className="grid grid-cols-2 border-b border-slate-500/10">
              <Metrica icon={Scissors} label="% Corte" borda={false}><EmBreve /></Metrica>
              <div className="border-l border-slate-500/10 pl-1.5">
                <Metrica icon={Users} label="HC planejado" borda={false}><EmBreve /></Metrica>
              </div>
            </div>
            <Metrica icon={Gauge} label="% Nível de serviço" borda={false}><EmBreve /></Metrica> */}

            <div className="mt-auto pt-2">
              <div className="flex flex-wrap gap-1.5">
                {d.categorias.map((c) => (
                  <span key={c} className="rounded-md bg-slate-500/10 px-2 py-0.5 text-[11.5px] text-slate-700 dark:text-slate-300">{c}</span>
                ))}
              </div>
              {!d.temDados && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Sem capacidade cadastrada para hoje</p>}
              <button type="button" onClick={onVerCapacidades}
                className="group/l mt-2 flex items-center gap-1 text-xs font-semibold text-slate-400 transition-colors hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer">
                Ver capacidades <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover/l:translate-x-0.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}

// ------------------------------------------------------------------ gráficos (SVG)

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
const rotulo = (v: number) => (v >= 1000 ? `${fmtN(v / 1000)}k` : fmtN(v));

interface Serie { nome: string; valores: (number | null)[]; cor: (i: number, v: number) => string }

/** Barras agrupadas por dia (uma por série) + linha opcional; área a partir de hoje sombreada. */
function BarrasDia({ dias, hoje, series, linha }: { dias: string[]; hoje: number; series: Serie[]; linha?: { nome: string; valores: (number | null)[]; cor: string } }) {
  const [ref, W] = useLargura<HTMLDivElement>();
  const H = 320;
  const estreito = W < 560;
  const L = estreito ? 34 : 46, R = 10, T = 14, B = estreito ? 26 : 40;
  const iw = Math.max(1, W - L - R), ih = H - T - B, n = dias.length;
  const todos = [...series.flatMap((s) => s.valores), ...(linha ? linha.valores : [])].filter((v): v is number => v != null);
  const passo = passoBonito((Math.max(1, ...todos) * 1.05) / 4);
  const ymax = passo * Math.ceil((Math.max(1, ...todos) * 1.05) / passo);
  const y = (v: number) => T + ih - (v / ymax) * ih;
  const gw = iw / n, slots = series.length, bw = Math.max(2, (gw * 0.86) / slots - 1.2);
  const grades: number[] = [];
  for (let v = 0; v <= ymax + 1e-9; v += passo) grades.push(v);
  return (
    <div ref={ref} className="relative h-[320px] w-full text-slate-500 dark:text-slate-400">
      {W > 0 && (
        <svg width={W} height={H} className="absolute inset-0">
          {grades.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={0.15} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="currentColor" className="font-mono">{rotulo(v)}</text>
            </g>
          ))}
          {hoje >= 1 && hoje <= n && (
            <g>
              <rect x={L + gw * (hoje - 1)} y={T} width={iw - gw * (hoje - 1)} height={ih} fill="currentColor" opacity={0.06} />
              <text x={L + gw * (hoje - 1) + 4} y={T + 10} fontSize={10} fill="currentColor" className="font-mono">A PARTIR DE HOJE →</text>
            </g>
          )}
          {dias.map((lb, i) => {
            const x0 = L + gw * i + (gw - (bw + 1.2) * slots) / 2;
            return (
              <g key={lb}>
                {series.map((s, j) => {
                  const v = s.valores[i];
                  if (v == null || v <= 0) return null;
                  const h = Math.max(1, T + ih - y(v));
                  return (
                    <rect key={s.nome} x={x0 + j * (bw + 1.2)} y={y(v)} width={bw} height={h} rx={1.5} fill={s.cor(i, v)}>
                      <title>{`${lb} · ${s.nome}: ${fmtN(v)}`}</title>
                    </rect>
                  );
                })}
                {(!estreito || i % 3 === 0) && (
                  <text transform={`translate(${L + gw * i + gw / 2 + (estreito ? 0 : 4)},${H - B + 14}) rotate(${estreito ? 0 : -35})`}
                    textAnchor={estreito ? "middle" : "end"} fontSize={10.5} fill="currentColor" fontWeight={i + 1 === hoje ? 700 : 400} className="font-mono">
                    {estreito ? lb.slice(0, 2) : lb}
                  </text>
                )}
              </g>
            );
          })}
          {linha && (() => {
            const pts = linha.valores.map((v, i) => (v == null ? null : [L + gw * i + gw / 2, y(v), v] as const));
            return (
              <g>
                <polyline points={pts.filter(Boolean).map((p) => `${p![0]},${p![1]}`).join(" ")} fill="none" stroke={linha.cor} strokeWidth={2} strokeLinejoin="round" />
                {pts.map((p, i) => p && (
                  <circle key={i} cx={p[0]} cy={p[1]} r={2.6} fill={linha.cor}><title>{`${dias[i]} · ${linha.nome}: ${fmtN(p[2])}`}</title></circle>
                ))}
              </g>
            );
          })()}
        </svg>
      )}
    </div>
  );
}

/** Linhas de % de ocupação no mês: realizada (azul) e projetada (laranja), com o limite de 95% e o dia de hoje. */
function LinhaOcupacao({ dias, real, proj, hoje }: { dias: string[]; real: (number | null)[]; proj: (number | null)[]; hoje: number }) {
  const [ref, W] = useLargura<HTMLDivElement>();
  const H = 300, L = 40, R = 14, T = 26, B = 28;
  const iw = Math.max(1, W - L - R), ih = H - T - B, n = dias.length;
  const todos = [...real, ...proj].filter((v): v is number => v != null);
  const lo = todos.length ? Math.max(0, Math.floor((Math.min(...todos) - 6) / 5) * 5) : 0;
  const hi = todos.length ? Math.min(100, Math.max(97, Math.ceil((Math.max(...todos) + 3) / 5) * 5)) : 100;
  const x = (i: number) => L + (iw * i) / Math.max(1, n - 1);
  const y = (v: number) => T + ih - ((v - lo) / Math.max(1, hi - lo)) * ih;
  const estreito = W < 560;
  const grades: number[] = [];
  for (let v = lo; v <= hi; v += hi - lo > 40 ? 10 : 5) grades.push(v);
  const serie = (vals: (number | null)[], cor: string, acima: (i: number) => boolean) => {
    const pts = vals.map((v, i) => (v == null ? null : { i, x: x(i), y: y(v), v })).filter(Boolean) as { i: number; x: number; y: number; v: number }[];
    return (
      <g>
        <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={cor} strokeWidth={2.2} strokeLinejoin="round" />
        {pts.map((p, k) => (
          <g key={p.i}>
            <circle cx={p.x} cy={p.y} r={2.6} fill={cor} />
            {(!estreito || k % 3 === 0) && (
              <text x={p.x} y={p.y + (acima(p.i) ? -8 : 15)} textAnchor="middle" fontSize={10} fontWeight={600} fill={cor} className="font-mono">{Math.round(p.v)}%</text>
            )}
          </g>
        ))}
      </g>
    );
  };
  return (
    <div ref={ref} className="relative h-[300px] w-full text-slate-500 dark:text-slate-400">
      {W > 0 && (
        <svg width={W} height={H} className="absolute inset-0">
          {grades.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={0.15} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill="currentColor" className="font-mono">{v}%</text>
            </g>
          ))}
          {95 >= lo && 95 <= hi && (
            <g>
              <line x1={L} x2={W - R} y1={y(95)} y2={y(95)} stroke="#ef4444" strokeDasharray="5 4" opacity={0.6} />
              <text x={W - R} y={y(95) - 5} textAnchor="end" fontSize={10} fill="#ef4444">limite 95%</text>
            </g>
          )}
          {hoje >= 1 && hoje <= n && (
            <g>
              <line x1={x(hoje - 1)} x2={x(hoje - 1)} y1={T - 8} y2={T + ih} stroke="currentColor" strokeDasharray="2 3" />
              <text x={x(hoje - 1) + 4} y={T - 12} fontSize={10} fill="currentColor" className="font-mono">HOJE</text>
            </g>
          )}
          {serie(proj, COR.proj, (i) => real[i] == null || (proj[i] ?? 0) >= (real[i] ?? 0))}
          {serie(real, COR.ocup, (i) => (real[i] ?? 0) > (proj[i] ?? -1))}
          {dias.map((d, i) => (!estreito || i % 3 === 0) && (
            <text key={d} x={x(i)} y={H - 8} textAnchor="middle" fontSize={10.5} fill="currentColor" fontWeight={i + 1 === hoje ? 700 : 400} className="font-mono">
              {estreito ? d.slice(0, 2) : d}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ detalhamento (popup)

const TITULOS: Record<Indicador, string> = {
  veic: "Recebimento — veículos inbound",
  frac: "Expedição — caixas fracionadas",
  fech: "Expedição — caixas fechadas",
  occ: "Ocupação",
  corte: "Cortes",
};

interface OcupacaoDia {
  dataOcupacao: string; categoria: string; subCategoria: string; qtdCapacidade: number; qtdOcupada: number; qtdLivre: number; qtdBloqueada: number | null;
}

const Kpi = ({ cor, a, b }: { cor: string; a: [string, string]; b?: [string, string] }) => (
  <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5 text-center" style={{ borderLeft: `3px solid ${cor}` }}>
    <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{a[0]}</div>
    <div className="my-1 font-mono text-2xl font-semibold tabular-nums">{a[1]}</div>
    {b && (
      <>
        <hr className="mx-2 my-2 border-slate-500/15" />
        <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{b[0]}</div>
        <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{b[1]}</div>
      </>
    )}
  </div>
);

const Legenda = ({ itens }: { itens: [string, string][] }) => (
  <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
    {itens.map(([n, c]) => (
      <span key={n} className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{n}</span>
    ))}
  </div>
);

export function DetalheIndicador({ tipo: tipoInicial, cd, cidade, capacidades, hojeIso, onClose, onVerCapacidades }: {
  tipo: Indicador; cd: string; cidade: string; capacidades: Capacidade[]; hojeIso: string; onClose: () => void; onVerCapacidades: () => void;
}) {
  const [tipo, setTipo] = useState<Indicador>(tipoInicial);
  const [categoria, setCategoria] = useState("Todas");
  const [sub, setSub] = useState<string | null>(null);
  const fechar = useRef<HTMLButtonElement>(null);

  const ano = Number(hojeIso.slice(0, 4)), mes = Number(hojeIso.slice(5, 7)) - 1, hoje = Number(hojeIso.slice(8, 10));
  const nd = new Date(ano, mes + 1, 0).getDate();
  const mm = String(mes + 1).padStart(2, "0");
  const dias = Array.from({ length: nd }, (_, i) => `${String(i + 1).padStart(2, "0")}/${mm}`);
  const isoDia = (d: number) => `${ano}-${mm}-${String(d).padStart(2, "0")}`;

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

  // ---- capacidade / realizado / remunerado do mês (veículos e caixas)
  const doMes = useMemo(
    () => capacidades.filter((c) => String(c.cd) === cd && c.dataMovimentacao?.startsWith(`${ano}-${mm}`)),
    [capacidades, cd, ano, mm]
  );
  const categoriasCap = useMemo(() => [...new Set(doMes.map((c) => c.categoria))].sort(), [doMes]);
  const serieMes = (campo: (c: Capacidade) => number | null | undefined, soPassado = false) =>
    Array.from({ length: nd }, (_, i) => {
      const d = i + 1;
      if (soPassado && d >= hoje) return null;
      const linhas = doMes.filter((c) => c.dataMovimentacao.startsWith(isoDia(d)) && (categoria === "Todas" || c.categoria === categoria));
      if (!linhas.length) return null;
      const vals = linhas.map(campo).filter((v) => v != null);
      return vals.length ? soma(vals.map(num)) : null;
    });

  // ---- ocupação (histórico do mês por subcategoria + projeção S&OP no 1965)
  const [ocup, setOcup] = useState<OcupacaoDia[] | null>(null);
  const [projSop, setProjSop] = useState<{ data: string; percentual: number | null }[] | null>(null);
  const [erroOcup, setErroOcup] = useState<string | null>(null);
  useEffect(() => {
    if (tipo !== "occ" || ocup) return;
    (async () => {
      try {
        const r = await apiFetch(`/api/ocupacao/historico?cd=${cd}&inicio=${isoDia(1)}&fim=${hojeIso}`);
        if (!r.ok) throw new Error(`${r.status}`);
        setOcup(await r.json());
      } catch (e: any) {
        setErroOcup(`Não consegui carregar o histórico de ocupação (${e.message}).`);
      }
      if (cd === "1965") {
        try {
          const r = await apiFetch(`/api/sop/projecao?categoria=TODAS&inicio=${hojeIso}&fim=${isoDia(nd)}`);
          if (r.ok) setProjSop(((await r.json()).dias || []).map((d: any) => ({ data: d.data, percentual: d.percentual })));
        } catch {
          /* sem projeção */
        }
      }
    })();
  }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  const conteudo = () => {
    if (tipo === "veic") {
      const cap = serieMes((c) => c.capacidadeInbound);
      const real = serieMes((c) => c.realizadoInbound, true);
      const rem = serieMes((c) => c.recebimentoRemunerado);
      const diasCap = cap.filter((v) => (v ?? 0) > 0).length;
      const passados = real.filter((v) => v != null).length;
      // aderência: só os dias que já têm realizado
      const capAteOntem = soma(cap.map((v, i) => (real[i] != null ? v : null))), capTot = soma(cap), realTot = soma(real);
      const remPassado = soma(rem.slice(0, hoje - 1));
      return (
        <>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            <Kpi cor={COR.cap} a={["Capacidade média", fmtN(diasCap ? capTot / diasCap : 0)]} b={["Capacidade total", fmtN(capTot)]} />
            <Kpi cor={COR.rem} a={["Remunerado médio", fmtN(passados ? remPassado / passados : 0)]} b={["Remunerado total", fmtN(soma(rem))]} />
            <Kpi cor={COR.real} a={["Realizado médio", fmtN(passados ? realTot / passados : 0)]} b={["Realizado total", fmtN(realTot)]} />
            <Kpi cor="#2563eb" a={["Aderência acum. mês", fmtP(capAteOntem ? (realTot / capAteOntem) * 100 : null)]}
              b={["Cenário fechamento do mês", fmtP(capTot ? ((realTot + soma(cap.slice(hoje - 1))) / capTot) * 100 : null)]} />
          </div>
          <Painel titulo="Capacidade × realizado × remunerado, por dia" legenda={[["Capacidade", COR.cap], ["Realizado", COR.real], ["Remunerado", COR.rem]]}>
            <BarrasDia dias={dias} hoje={hoje} series={[
              { nome: "Capacidade", valores: cap, cor: () => COR.cap },
              { nome: "Realizado", valores: real, cor: () => COR.real },
              { nome: "Remunerado", valores: rem, cor: () => COR.rem },
            ]} />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Aderência acumulada = realizado ÷ capacidade dos dias de 01/{mm} até ontem que já têm realizado. Cenário = (realizado até ontem + capacidade de hoje até {nd}/{mm}) ÷ capacidade do mês.
            </p>
          </Painel>
        </>
      );
    }
    if (tipo === "frac" || tipo === "fech") {
      const cap = serieMes((c) => (tipo === "frac" ? c.capacidadeOutboundFracionado : c.capacidadeOutboundFechado));
      const real = serieMes((c) => (tipo === "frac" ? c.realizadoFracionado : c.realizadoFechada), true);
      if (!soma(cap) && !soma(real)) {
        return <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">
          O CD {cd} não tem {tipo === "frac" ? "caixas fracionadas" : "caixas fechadas"} neste mês.
        </div>;
      }
      const diasCap = cap.filter((v) => (v ?? 0) > 0).length;
      const passados = real.filter((v) => v != null);
      const realTot = soma(real), capTot = soma(cap), capAteOntem = soma(cap.map((v, i) => (real[i] != null ? v : null)));
      const acima = real.filter((v, i) => v != null && v > (cap[i] ?? 0)).length;
      return (
        <>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            <Kpi cor={COR.linha} a={["Capacidade média", fmtN(diasCap ? capTot / diasCap : 0)]} b={["Capacidade total", fmtN(capTot)]} />
            <Kpi cor="#10b981" a={["Realizado médio", fmtN(passados.length ? realTot / passados.length : 0)]} b={["Realizado total", fmtN(realTot)]} />
            <Kpi cor={COR.acima} a={["Realizado máximo", fmtN(passados.length ? Math.max(...(passados as number[])) : null)]} b={["Dias acima da capacidade", fmtN(acima)]} />
            <Kpi cor="#2563eb" a={["Aderência acum. mês", fmtP(capAteOntem ? (realTot / capAteOntem) * 100 : null)]}
              b={["Cenário fechamento do mês", fmtP(capTot ? ((realTot + soma(cap.slice(hoje - 1))) / capTot) * 100 : null)]} />
          </div>
          <Painel titulo="Expedição realizada × capacidade, por dia" legenda={[["Dentro da capacidade", COR.rem], ["Acima da capacidade", COR.acima], ["Capacidade", COR.linha]]}>
            <BarrasDia dias={dias} hoje={hoje} linha={{ nome: "Capacidade", valores: cap, cor: COR.linha }} series={[
              { nome: "Realizado", valores: real, cor: (i, v) => (v > (cap[i] ?? 0) ? COR.acima : COR.rem) },
            ]} />
          </Painel>
        </>
      );
    }
    // ocupação
    if (erroOcup) return <div className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{erroOcup}</div>;
    if (!ocup) return <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">Carregando ocupação…</div>;
    if (!ocup.length) return <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 p-10 text-center text-slate-500">CD {cd} sem fotos de ocupação neste mês.</div>;
    const ultima = ocup.reduce((m, o) => (o.dataOcupacao > m ? o.dataOcupacao : m), "");
    const filtradas = ocup.filter((o) => categoria === "Todas" || o.categoria === categoria);
    const pct = (ls: OcupacaoDia[]) => {
      const cap = soma(ls.map((o) => num(o.qtdCapacidade))), bq = soma(ls.map((o) => num(o.qtdBloqueada))), oc = soma(ls.map((o) => num(o.qtdOcupada)));
      return cap - bq > 0 ? (oc / (cap - bq)) * 100 : null;
    };
    const subs = [...new Set(filtradas.filter((o) => o.dataOcupacao === ultima).map((o) => o.subCategoria))]
      .map((s) => {
        const ls = filtradas.filter((o) => o.dataOcupacao === ultima && o.subCategoria === s);
        return {
          n: s, cat: ls[0].categoria,
          cap: soma(ls.map((o) => num(o.qtdCapacidade))), oc: soma(ls.map((o) => num(o.qtdOcupada))),
          lv: soma(ls.map((o) => num(o.qtdLivre))), bq: soma(ls.map((o) => num(o.qtdBloqueada))), pct: pct(ls),
        };
      })
      .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
    const tot = { cap: soma(subs.map((s) => s.cap)), oc: soma(subs.map((s) => s.oc)), lv: soma(subs.map((s) => s.lv)), bq: soma(subs.map((s) => s.bq)) };
    const pctTot = tot.cap - tot.bq > 0 ? (tot.oc / (tot.cap - tot.bq)) * 100 : null;
    const doDia = (d: number) => filtradas.filter((o) => o.dataOcupacao.startsWith(isoDia(d)) && (!sub || o.subCategoria === sub));
    const real = Array.from({ length: nd }, (_, i) => (i + 1 <= hoje ? pct(doDia(i + 1)) : null));
    // projeção (só 1965, total do CD): ocupação de hoje + variação que o S&OP projeta para cada dia
    let proj: (number | null)[] = Array(nd).fill(null);
    const usaProj = cd === "1965" && categoria === "Todas" && !sub && projSop?.length;
    if (usaProj) {
      const base = projSop!.find((p) => p.data === hojeIso)?.percentual;
      const realHoje = [...real].reverse().find((v) => v != null) ?? null;
      if (base != null && realHoje != null) {
        proj = Array.from({ length: nd }, (_, i) => {
          const p = projSop!.find((x) => x.data === isoDia(i + 1))?.percentual;
          return i + 1 >= hoje && p != null ? Math.min(100, Math.max(0, realHoje + (p - base))) : null;
        });
      }
    }
    const fimMes = proj[nd - 1];
    return (
      <>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
          {[["Qtd capacidade", fmtN(tot.cap)], ["Qtd ocupada", fmtN(tot.oc)], ["Qtd livre", fmtN(tot.lv)], ["Qtd bloqueada", fmtN(tot.bq)]].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5 text-center">
              <div className="font-mono text-2xl font-semibold tabular-nums">{v}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{l}</div>
            </div>
          ))}
          <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5 text-center">
            <div className="font-mono text-2xl font-semibold tabular-nums" style={{ color: corOcupacaoHex(pctTot) }}>{fmtP(pctTot)}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">% ocupação</div>
          </div>
          <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5 text-center">
            <div className="font-mono text-2xl font-semibold tabular-nums" style={{ color: corOcupacaoHex(fimMes) }}>{fmtP(fimMes)}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{fimMes != null ? `% projetada ${nd}/${mm}` : "sem projeção para este filtro"}</div>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3">
          <table className="w-full min-w-[560px] text-[13.5px] tabular-nums">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400">
                {["Subcategoria", "Qtd capacidade", "Qtd ocupada", "Qtd livre", "% ocupação ▾"].map((t, i) => (
                  <th key={t} className={`border-b border-slate-500/15 px-2 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.n} onClick={() => setSub(sub === s.n ? null : s.n)}
                  className={`cursor-pointer border-b border-slate-500/10 hover:bg-slate-500/5 ${sub === s.n ? "bg-blue-500/10" : ""}`}>
                  <td className="px-2 py-1.5">{s.n}</td>
                  <td className="px-2 py-1.5 text-right">{fmtN(s.cap)}</td>
                  <td className="px-2 py-1.5 text-right">{fmtN(s.oc)}</td>
                  <td className="px-2 py-1.5 text-right">{fmtN(s.lv)}</td>
                  <td className="px-2 py-1.5 text-right font-semibold" style={{ color: corOcupacaoHex(s.pct) }}>{fmtP(s.pct)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr onClick={() => setSub(null)} className="cursor-pointer font-bold">
                <td className="px-2 py-2">Total</td>
                <td className="px-2 py-2 text-right">{fmtN(tot.cap)}</td>
                <td className="px-2 py-2 text-right">{fmtN(tot.oc)}</td>
                <td className="px-2 py-2 text-right">{fmtN(tot.lv)}</td>
                <td className="px-2 py-2 text-right">{fmtP(pctTot)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Foto de {ultima.slice(8, 10)}/{ultima.slice(5, 7)}. Clique numa subcategoria para ver a linha dela no gráfico; clique em Total para voltar.
          </p>
        </div>
        <Painel titulo={`Ocupação dia a dia · ${sub || "Total"}`} legenda={usaProj ? [["Realizada (%)", COR.ocup], ["Projetada (%)", COR.proj]] : [["Realizada (%)", COR.ocup]]}>
          <LinhaOcupacao dias={dias} real={real} proj={proj} hoje={hoje} />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {cd === "1965"
              ? "Projetada = ocupação de hoje + a variação que a projeção S&OP prevê para cada dia (só no total do CD, sem filtro)."
              : "Projeção de ocupação só existe para o CD 1965 (S&OP)."}
          </p>
        </Painel>
      </>
    );
  };

  const filtroCategorias = tipo === "occ" ? [...new Set((ocup || []).map((o) => o.categoria))].sort() : categoriasCap;
  const sel = "h-10 min-w-[170px] rounded-lg border border-slate-500/20 bg-white dark:bg-slate-900 px-2.5 font-mono text-sm";
  const lbl = "flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-950/45 px-4 py-[4vh] backdrop-blur-[2px]"
      role="dialog" aria-modal="true" aria-label={TITULOS[tipo]} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        className="w-full max-w-[1180px] overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-950 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="flex items-center gap-3 border-b border-slate-500/10 bg-white dark:bg-slate-900 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">{TITULOS[tipo]}</h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400">CD {cd} · {cidade} · {MESES[mes]}/{ano} · hoje {String(hoje).padStart(2, "0")}/{mm}</p>
          </div>
          <button ref={fechar} type="button" onClick={onClose} aria-label="Fechar"
            className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg bg-slate-500/10 hover:bg-slate-500/20 cursor-pointer"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3">
            <label className={lbl}>Categoria
              <select className={sel} value={categoria} onChange={(e) => { setCategoria(e.target.value); setSub(null); }}>
                {["Todas", ...filtroCategorias].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            {(tipo === "frac" || tipo === "fech") && (
              <label className={lbl}>Tipo de demanda
                <select className={sel} value={tipo} onChange={(e) => setTipo(e.target.value as Indicador)}>
                  <option value="frac">Picking fracionado</option>
                  <option value="fech">Picking fechado</option>
                </select>
              </label>
            )}
            <button type="button" onClick={() => { setCategoria("Todas"); setSub(null); }}
              className="h-10 rounded-lg bg-slate-500/10 px-3 text-sm font-semibold hover:bg-slate-500/20 cursor-pointer">Limpar filtros</button>
            {tipo !== "occ" && (
              <button type="button" onClick={onVerCapacidades}
                className="ml-auto flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-blue-600 hover:bg-blue-500/10 dark:text-blue-400 cursor-pointer">
                Ver capacidades <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
          {conteudo()}
        </div>
      </motion.div>
    </div>
  );
}

function Painel({ titulo, legenda, children }: { titulo: string; legenda: [string, string][]; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-4 py-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] font-bold uppercase tracking-wide">{titulo}</h4>
        <Legenda itens={legenda} />
      </div>
      {children}
    </div>
  );
}
