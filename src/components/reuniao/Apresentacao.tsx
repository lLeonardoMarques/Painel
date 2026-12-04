import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle, Boxes, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Maximize2, Minimize2, PackageX, RefreshCw, Truck,
} from "lucide-react";
import { apiFetch } from "../../services/api";
import {
  NOME_PAUTA, categoriasDoCd, ddmm, fmt, fmtP, montarAgenda, montarBacklog, montarOcupacao, somaDias, titulo,
  type AgendaCd, type BacklogCd, type ItensResposta, type LinhaBacklog, type OcupacaoCd, type OcupacaoLinha, type Pauta,
  type ValorAgenda,
} from "./dados";
import { ELOS, NOME_ELO, STATUS, cargasDoCd, diasDeFaturamento, indiceElo, isoDoSerial, type Carga, type Sentido, type Status } from "./transferencias";

// ---------------------------------------------------------------------------
// Reunião S&OE em modo apresentação (é a página): capa com os pontos de atenção do dia e, por CD, três slides na ordem:
// 1) backlog, 2) agendas previstas, 3) ocupação, 4) transferências (a receber e a expedir, do Painel de Cargas Regionais). Cada slide abre com a leitura do dado (o "porquê olhar"), destaca o
// que está fora do normal e, opcionalmente, pula o que não tem ponto a discutir. Mesmos números da página (dados.ts).
// ---------------------------------------------------------------------------

type Etapa = "backlog" | "agenda" | "ocup" | "transf";
interface Slide { chave: string; cd?: number; etapa?: Etapa }
const ETAPAS: { v: Etapa; t: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { v: "backlog", t: "Backlog", icon: PackageX },
  { v: "agenda", t: "Agendas previstas", icon: CalendarClock },
  { v: "ocup", t: "Ocupação", icon: Boxes },
  { v: "transf", t: "Transferências", icon: Truck },
];
const LIMITE_ATENCAO = 80, LIMITE_CRITICO = 90;
const COBERTURA_ALTA = 180;
const diaSemana = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
const corOcup = (p: number | null) => (p == null ? "#94a3b8" : p >= LIMITE_CRITICO ? "#e11d48" : p >= LIMITE_ATENCAO ? "#f59e0b" : "#10b981");

// ------------------------------------------------------------------ leituras (o resumo de cada slide)

interface LeituraAgenda { deptos: { nome: string; v: AgendaCd["deptos"][number]["v"]; desvio: number | null; diadesvio: string | null; negativos: number }[]; estouros: number }
function lerAgenda(a: AgendaCd, dias: string[]): LeituraAgenda {
  const deptos = a.deptos.map((d) => {
    let desvio: number | null = null, diadesvio: string | null = null, negativos = 0;
    dias.forEach((dia) => {
      const x = d.v.DISPONIVEL?.[dia];
      if (x == null) return;
      if (x < 0) negativos++;
      if (desvio == null || x < desvio) { desvio = x; diadesvio = dia; }
    });
    return { nome: d.nome, v: d.v, desvio, diadesvio, negativos };
  }).sort((x, y) => (x.desvio ?? 1e9) - (y.desvio ?? 1e9));
  return { deptos, estouros: deptos.filter((d) => d.negativos > 0).length };
}

function fornecedoresDoBacklog(b: BacklogCd) {
  const m = new Map<string, number>();
  b.cats.forEach((c) => c.ls.forEach((l) => m.set(l.nome, (m.get(l.nome) || 0) + l.qtd)));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** Pontos de atenção de um CD, do mais grave para o menos (para a capa). */
function pontos(cd: number, b: BacklogCd, la: LeituraAgenda, o: OcupacaoCd | null, tr?: Record<Sentido, Carga[]>) {
  const ps: { peso: number; texto: string; etapa: Etapa }[] = [];
  la.deptos.filter((d) => d.negativos > 0).slice(0, 2).forEach((d) =>
    ps.push({ peso: 100 + Math.abs(d.desvio ?? 0), texto: `CD ${cd} · agenda de ${titulo(d.nome)} estoura em ${d.negativos} dia(s) (desvio ${fmt(d.desvio)} em ${ddmm(d.diadesvio!)})`, etapa: "agenda" }));
  if (b.total > 0) ps.push({ peso: 50 + b.total, texto: `CD ${cd} · ${b.total} senha(s) em backlog${b.cats[0] ? `, ${b.cats[0].cat} concentra ${b.cats[0].total}` : ""}`, etapa: "backlog" });
  o?.subs.filter((s) => (s.pct ?? 0) >= LIMITE_CRITICO).slice(0, 2).forEach((s) =>
    ps.push({ peso: 80 + (s.pct ?? 0), texto: `CD ${cd} · ${titulo(s.n)} com ${fmtP(s.pct)} de ocupação`, etapa: "ocup" }));
  (["receber", "expedir"] as Sentido[]).forEach((sentido) => {
    const atrasadas = tr?.[sentido].filter((c) => c.status === "red").length || 0;
    if (atrasadas) ps.push({ peso: 60 + atrasadas * 5, texto: `CD ${cd} · ${atrasadas} transferência(s) atrasada(s) a ${sentido}`, etapa: "transf" });
  });
  return ps;
}

interface DadosCd { b: BacklogCd; a: AgendaCd; la: LeituraAgenda; o: OcupacaoCd | null; tr: Record<Sentido, Carga[]> }

// ------------------------------------------------------------------ componente

interface Props {
  pauta: Pauta;
  onPauta: (p: Pauta) => void;
  hoje: string;
  dias: string[];
  agendas: ValorAgenda[];
  backlog: LinhaBacklog[];
  cds: number[];
  carregando: boolean;
  erro: string | null;
  atualizadoEm: Date | null;
  onAtualizar: () => void;
  cargas: Carga[];
  erroCargas: string | null;
  cargasAtualizadasEm: string | null;
}

export default function Apresentacao({
  pauta, onPauta, hoje, dias, agendas, backlog, cds, carregando, erro, atualizadoEm, onAtualizar, cargas, erroCargas, cargasAtualizadasEm,
}: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const [ocupacao, setOcupacao] = useState<Record<number, OcupacaoLinha[]>>({});
  // itens por "cd|subcategoria" (null = carregando) e a subcategoria escolhida em cada CD
  const [itens, setItens] = useState<Record<string, ItensResposta | null>>({});
  const [subEscolhida, setSubEscolhida] = useState<Record<number, string>>({});
  const [pular, setPular] = useState(() => {
    try {
      return localStorage.getItem("reuniao_soe_pular") !== "0";
    } catch {
      return true;
    }
  });
  const [atual, setAtual] = useState<string>("capa");
  const [direcao, setDirecao] = useState(1);
  const [telaCheia, setTelaCheia] = useState(!!document.fullscreenElement);

  // ocupação de todos os CDs da pauta (foto mais recente dos últimos dias)
  useEffect(() => {
    let vivo = true;
    cds.forEach(async (cd) => {
      try {
        const r = await apiFetch(`/api/ocupacao/historico?cd=${cd}&inicio=${somaDias(hoje, -3)}&fim=${hoje}`);
        const ls: OcupacaoLinha[] = r.ok ? await r.json() : [];
        if (vivo) setOcupacao((o) => ({ ...o, [cd]: ls }));
      } catch {
        if (vivo) setOcupacao((o) => ({ ...o, [cd]: [] }));
      }
    });
    return () => {
      vivo = false;
    };
  }, [cds, hoje]);

  const porCd = useMemo(() => {
    const m: Record<number, DadosCd> = {};
    cds.forEach((cd) => {
      const a = montarAgenda(agendas, cd, pauta, dias);
      m[cd] = {
        b: montarBacklog(backlog, cd, pauta), a, la: lerAgenda(a, dias), o: montarOcupacao(ocupacao[cd], cd, pauta),
        tr: { receber: cargasDoCd(cargas, cd, "receber"), expedir: cargasDoCd(cargas, cd, "expedir") },
      };
    });
    return m;
  }, [cds, agendas, backlog, pauta, dias, ocupacao, cargas]);

  const pedidos = useRef(new Set<string>());
  const carregarItens = useCallback(async (cd: number, sub: string) => {
    const chave = `${cd}|${sub}`;
    if (pedidos.current.has(chave)) return;
    pedidos.current.add(chave);
    setItens((x) => ({ ...x, [chave]: null }));
    try {
      const q = new URLSearchParams({ cd: String(cd), subCategoria: sub, limite: "10" });
      categoriasDoCd(cd, pauta).forEach((c) => q.append("categoria", c));
      const r = await apiFetch(`/api/ocupacao/itens?${q}`);
      const j: ItensResposta | null = r.ok ? await r.json() : null;
      setItens((x) => ({ ...x, [chave]: j }));
    } catch {
      setItens((x) => ({ ...x, [chave]: { data: null, totalItens: 0, totalPallets: 0, totalCaixas: 0, subCategorias: [], itens: [] } }));
    }
  }, [pauta]);

  // já deixa carregados os itens da subcategoria mais ocupada de cada CD
  useEffect(() => {
    cds.forEach((cd) => {
      const sub = porCd[cd]?.o?.subs[0]?.n;
      if (sub) void carregarItens(cd, sub);
    });
  }, [cds, porCd, carregarItens]);

  const slides: Slide[] = useMemo(() => {
    const lista: Slide[] = [{ chave: "capa" }];
    cds.forEach((cd) => {
      const d = porCd[cd];
      if (!d) return;
      const tem: Record<Etapa, boolean> = {
        backlog: d.b.total > 0,
        agenda: d.a.deptos.length > 0,
        ocup: d.o == null || d.o.subs.length > 0, // ainda carregando: mantém
        transf: d.tr.receber.length + d.tr.expedir.length > 0,
      };
      const etapas = ETAPAS.map((e) => e.v).filter((e) => !pular || tem[e]);
      etapas.forEach((e) => lista.push({ chave: `${cd}-${e}`, cd, etapa: e }));
    });
    return lista;
  }, [cds, porCd, pular]);

  const idx = Math.max(0, slides.findIndex((s) => s.chave === atual));
  const slide = slides[idx];
  const ir = useCallback((alvo: number) => {
    const i = Math.min(slides.length - 1, Math.max(0, alvo));
    setDirecao(i >= idx ? 1 : -1);
    setAtual(slides[i].chave);
  }, [slides, idx]);

  const alternarTelaCheia = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void raiz.current?.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const muda = () => setTelaCheia(document.fullscreenElement === raiz.current);
    document.addEventListener("fullscreenchange", muda);
    return () => document.removeEventListener("fullscreenchange", muda);
  }, []);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /INPUT|SELECT|TEXTAREA/.test(alvo.tagName)) return;
      // espaço/Enter num botão focado já clicam nele
      if (alvo?.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); ir(idx + 1); }
      else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); ir(idx - 1); }
      else if (e.key === "Home") ir(0);
      else if (e.key === "End") ir(slides.length - 1);
      else if (e.key.toLowerCase() === "f") alternarTelaCheia();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ir, idx, slides.length]);

  useEffect(() => {
    try {
      localStorage.setItem("reuniao_soe_pular", pular ? "1" : "0");
    } catch {
      /* storage indisponível */
    }
  }, [pular]);

  const dataLonga = new Date(`${hoje}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
  const d = slide?.cd != null ? porCd[slide.cd] : null;

  return (
    <div ref={raiz} className="flex min-h-0 w-full flex-1 flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100" aria-label="Reunião S&OE">
      {/* barra superior */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-500/10 bg-white/80 px-4 py-2.5 backdrop-blur dark:bg-slate-900/80 sm:px-6">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Reunião S&OE · {NOME_PAUTA[pauta]}</p>
          <p className="truncate text-sm font-semibold capitalize">{dataLonga}</p>
        </div>
        {slide?.cd != null && (
          <div className="flex items-center gap-1.5" aria-label="Etapa">
            <span className="mr-1 rounded-lg bg-blue-600 px-2.5 py-1 font-mono text-sm font-bold text-white">CD {slide.cd}</span>
            {ETAPAS.map((e, i) => {
              const s = slides.find((x) => x.cd === slide.cd && x.etapa === e.v);
              const on = slide.etapa === e.v;
              return (
                <button key={e.v} type="button" disabled={!s} onClick={() => s && ir(slides.indexOf(s))}
                  className={`hidden items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors sm:inline-flex cursor-pointer disabled:cursor-default disabled:opacity-35 ${on ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-slate-500/10 hover:bg-slate-500/20"}`}>
                  <span className="font-mono">{i + 1}</span> {e.t}
                </button>
              );
            })}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-500/10 p-0.5" role="tablist" aria-label="Pauta">
            {(["PGC", "PER"] as Pauta[]).map((p) => (
              <button key={p} type="button" role="tab" aria-selected={pauta === p} onClick={() => onPauta(p)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${pauta === p ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"}`}>
                {NOME_PAUTA[p]}
              </button>
            ))}
          </div>
          {/* <button type="button" onClick={onAtualizar} disabled={carregando} title="Recarregar agendas, backlog e ocupação"
            className="flex h-9 items-center gap-1.5 rounded-lg bg-slate-500/10 px-2.5 text-xs font-semibold hover:bg-slate-500/20 disabled:opacity-50 cursor-pointer">
            <RefreshCw className={`h-4 w-4 ${carregando ? "animate-spin" : ""}`} />
            <span className="hidden md:inline">{atualizadoEm ? atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "Atualizar"}</span>
          </button> */}
          {/* <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300" title="Não mostra o slide sem nada a discutir (sem backlog, sem agenda)">
            <input type="checkbox" checked={pular} onChange={(e) => setPular(e.target.checked)} className="h-4 w-4 accent-blue-600" />
            Pular o que está ok
          </label> */}
          <button type="button" onClick={alternarTelaCheia} title="Tela cheia (F)" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-500/10 hover:bg-slate-500/20 cursor-pointer">
            {telaCheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {erro && <div className="bg-rose-500/10 px-6 py-2 text-sm text-rose-700 dark:text-rose-300">{erro}</div>}
      {/* slide */}
      {/* fonte maior nos slides (para a sala): os tamanhos do Tailwind 4 vêm destas variáveis */}
      <main className="relative flex-1 overflow-y-auto overflow-x-hidden"
        style={{ ["--text-xs" as any]: "0.85rem", ["--text-sm" as any]: "1rem", ["--text-base" as any]: "1.125rem", ["--text-lg" as any]: "1.3rem", ["--text-xl" as any]: "1.45rem" }}>
        {carregando && !cds.length && <p className="px-8 py-10 text-slate-500">Carregando agendas e backlog…</p>}
        <AnimatePresence mode="wait" custom={direcao}>
          <motion.div key={slide?.chave}
            initial={{ opacity: 0, x: 24 * direcao }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 * direcao }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-8 sm:py-7">
            {slide?.chave === "capa" && (
              <Capa pauta={pauta} cds={cds} porCd={porCd} onIr={(cd, e) => {
                const s = slides.find((x) => x.cd === cd && (!e || x.etapa === e)) || slides.find((x) => x.cd === cd);
                if (s) ir(slides.indexOf(s));
              }} />
            )}
            {d && slide?.etapa === "backlog" && <SlideBacklog cd={slide.cd!} b={d.b} />}
            {d && slide?.etapa === "agenda" && <SlideAgenda cd={slide.cd!} a={d.a} la={d.la} dias={dias} />}
            {d && slide?.etapa === "ocup" && (() => {
              const cd = slide.cd!;
              const sub = subEscolhida[cd] ?? d.o?.subs[0]?.n ?? null;
              return (
                <SlideOcupacao cd={cd} o={d.o} sub={sub} itens={sub ? itens[`${cd}|${sub}`] : undefined}
                  onSub={(s) => {
                    setSubEscolhida((x) => ({ ...x, [cd]: s }));
                    void carregarItens(cd, s);
                  }} />
              );
            })()}
            {d && slide?.etapa === "transf" && (
              <SlideTransferencias key={slide.cd} cd={slide.cd!} tr={d.tr} erro={erroCargas} atualizadoEm={cargasAtualizadasEm} />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

  
      <footer className="border-t border-slate-500/10 bg-white/80 px-4 py-2 backdrop-blur dark:bg-slate-900/80 sm:px-6">
        <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-500/15">
          <div className="h-full rounded-full bg-blue-600 transition-all duration-300" style={{ width: `${((idx + 1) / slides.length) * 100}%` }} />
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => ir(idx - 1)} disabled={idx === 0} aria-label="Anterior"
            className="flex h-9 items-center gap-1 rounded-lg bg-slate-500/10 px-3 text-sm font-semibold hover:bg-slate-500/20 disabled:opacity-40 cursor-pointer">
            <ChevronLeft className="h-4 w-4" /> <span className="hidden sm:inline">Anterior</span>
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-x-auto">
            {cds.filter((cd) => slides.some((s) => s.cd === cd)).map((cd) => {
              const on = slide?.cd === cd;
              return (
                <button key={cd} type="button" onClick={() => ir(slides.findIndex((s) => s.cd === cd))}
                  className={`shrink-0 rounded-md px-2 py-1 font-mono text-[13px] font-semibold cursor-pointer ${on ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-500/10"}`}>
                  {cd}
                </button>
              );
            })}
          </div>
          {/* <span className="hidden font-mono text-xs text-slate-500 md:inline">{idx + 1}/{slides.length} · ← → espaço · F tela cheia</span> */}
          <button type="button" onClick={() => ir(idx + 1)} disabled={idx >= slides.length - 1} aria-label="Próximo"
            className="flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer">
            <span className="hidden sm:inline">Próximo</span> <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ peças visuais

function Titulo({ etapa, cd }: { etapa: Etapa; cd: number }) {
  const e = ETAPAS.find((x) => x.v === etapa)!;
  return (
    <h2 className="mb-5 flex items-center gap-2.5 text-[clamp(1.2rem,2.2vw,1.9rem)] font-semibold tracking-tight sm:mb-6">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400"><e.icon className="h-5 w-5" /></span>
      <span className="text-blue-600 dark:text-blue-400">{ETAPAS.indexOf(e) + 1}</span> {e.t} <span className="text-slate-400">· CD {cd}</span>
    </h2>
  );
}

const Vazio = ({ children, ok }: { children: React.ReactNode; ok?: boolean }) => (
  <div className={`flex items-center gap-3 rounded-2xl border border-slate-500/10 bg-white p-5 shadow-sm dark:bg-slate-900 ${ok ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}>
    {ok && <CheckCircle2 className="h-6 w-6" />} {children}
  </div>
);

const Cartao = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`rounded-2xl border border-slate-500/10 bg-white p-4 shadow-sm dark:bg-slate-900 sm:p-5 ${className}`}>{children}</div>
);

const Numero = ({ valor, rotulo, cor }: { valor: string; rotulo: string; cor?: string }) => (
  <div>
    <div className="font-mono text-[clamp(1.6rem,3vw,2.6rem)] font-semibold leading-none tabular-nums" style={cor ? { color: cor } : undefined}>{valor}</div>
    <div className="mt-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{rotulo}</div>
  </div>
);

// ------------------------------------------------------------------ capa

function Capa({ pauta, cds, porCd, onIr }: {
  pauta: Pauta; cds: number[]; porCd: Record<number, DadosCd>;
  onIr: (cd: number, etapa?: Etapa) => void;
}) {
  const atencao = cds.flatMap((cd) => (porCd[cd] ? pontos(cd, porCd[cd].b, porCd[cd].la, porCd[cd].o, porCd[cd].tr).map((p) => ({ ...p, cd })) : []))
    .sort((a, b) => b.peso - a.peso);
  const totalBacklog = cds.reduce((s, cd) => s + (porCd[cd]?.b.total || 0), 0);
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">Alinhamento diário · {NOME_PAUTA[pauta]}</p>
      <h2 className="mt-2 text-[clamp(1.6rem,3.4vw,3rem)] font-semibold leading-tight tracking-tight">
        {atencao.length ? `${new Set(atencao.map((p) => p.cd)).size} de ${cds.length} CDs com pontos de atenção` : "Operação dentro do esperado hoje"}
      </h2>
      <p className="mt-1 text-slate-500 dark:text-slate-400">{cds.length} CDs · {totalBacklog} senha(s) em backlog</p>

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Cartao>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide"><AlertTriangle className="h-4 w-4 text-amber-500" /> Pontos de atenção
            {atencao.length > 8 && <span className="text-xs font-medium normal-case tracking-normal text-slate-500">os 8 mais graves de {atencao.length}</span>}</h3>
          {atencao.length ? (
            <ol className="space-y-1.5">
              {atencao.slice(0, 8).map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => onIr(p.cd, p.etapa)}
                    className="flex w-full items-start gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-slate-500/10 cursor-pointer">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-500/15 font-mono text-[13px] font-bold text-rose-600 dark:text-rose-400">{i + 1}</span>
                    <span className="text-[17px] leading-snug">{p.texto}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-5 w-5" /> Sem backlog, sem agenda estourada e sem área acima de {LIMITE_CRITICO}%.</p>
          )}
        </Cartao>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(210px,1fr))]">
          {cds.map((cd) => {
            const x = porCd[cd];
            if (!x) return null;
            const estouro = x.la.estouros;
            return (
              <button key={cd} type="button" onClick={() => onIr(cd)}
                className="rounded-2xl border border-slate-500/10 bg-white p-4 text-left shadow-sm transition-transform hover:-translate-y-0.5 dark:bg-slate-900 cursor-pointer">
                <div className="font-mono text-lg font-bold">CD {cd}</div>
                <dl className="mt-2 space-y-1 text-sm">
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Backlog</dt>
                    <dd className={`font-mono font-semibold ${x.b.total ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>{x.b.total}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Agenda</dt>
                    <dd className={`font-semibold ${!x.a.deptos.length ? "text-slate-400" : estouro ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                      {!x.a.deptos.length ? "sem agenda" : estouro ? `${estouro} depto(s) acima` : "ok"}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Ocupação</dt>
                    <dd className="font-mono font-semibold" style={{ color: corOcup(x.o?.pct ?? null) }}>{x.o ? fmtP(x.o.pct) : "…"}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Transf. atrasadas</dt>
                    {(() => {
                      const at = [...x.tr.receber, ...x.tr.expedir].filter((c) => c.status === "red").length;
                      return <dd className={`font-mono font-semibold ${at ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>{at}</dd>;
                    })()}</div>
                </dl>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 1) backlog

function SlideBacklog({ cd, b }: { cd: number; b: BacklogCd }) {
  const forn = fornecedoresDoBacklog(b);
  const max = Math.max(1, ...b.cats.map((c) => c.total));
  return (
    <>
      <Titulo etapa="backlog" cd={cd} />
      {!b.total ? (
        <Vazio ok>Nenhuma senha em backlog neste CD na pauta.</Vazio>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
          <Cartao className="flex flex-col gap-5">
            <Numero valor={String(b.total)} rotulo="senhas em backlog" cor="#e11d48" />
            <Numero valor={String(b.cats.length)} rotulo="categorias" />
            <Numero valor={String(forn.length)} rotulo="fornecedores" />
            {forn.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Fornecedores com mais senhas</p>
                <ul className="space-y-1 text-sm">
                  {forn.slice(0, 5).map(([n, q]) => (
                    <li key={n} className="flex justify-between gap-3"><span className="truncate">{n}</span><span className="font-mono font-semibold">{q}</span></li>
                  ))}
                </ul>
              </div>
            )}
          </Cartao>
          <Cartao>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Por categoria</p>
            <div className="space-y-4">
              {b.cats.map((c) => (
                <div key={c.cat}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[17px] font-semibold">{c.cat}</span>
                    <span className="font-mono text-lg font-semibold">{c.total}</span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-500/15">
                    <div className="h-full rounded-full bg-rose-500" style={{ width: `${(c.total / max) * 100}%` }} />
                  </div>
                  <p className="mt-1 text-[15px] text-slate-500 dark:text-slate-400">
                    {c.ls.slice(0, 4).map((l) => `${l.fornecedor} (${l.qtd})`).join(" · ")}{c.ls.length > 4 ? ` · +${c.ls.length - 4}` : ""}
                  </p>
                </div>
              ))}
            </div>
          </Cartao>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ 2) agendas previstas

function SlideAgenda({ cd, a, la, dias }: { cd: number; a: AgendaCd; la: LeituraAgenda; dias: string[] }) {
  // desvio = capacidade − agendado (negativo: agendado acima da capacidade)
  const desvio = (v: number | undefined) => (v == null ? "—" : v > 0 ? `+${fmt(v)}` : fmt(v));
  const cel = (disp: number | undefined, cap: number | undefined) => {
    if (disp == null) return "bg-transparent text-slate-400";
    if (disp < 0) return "bg-rose-600 text-white";
    if (cap && disp <= cap * 0.1) return "bg-amber-400/80 text-slate-900";
    return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
  };
  return (
    <>
      <Titulo etapa="agenda" cd={cd} />
      {!a.deptos.length && <Vazio>Sem agenda importada para os próximos dias.</Vazio>}
      {a.deptos.length > 0 && (
        <div className="space-y-5">
          {/* total da pauta por dia */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {dias.map((dia) => {
              const cap = a.total.CAPACIDADE?.[dia], real = a.total.REALIZADO?.[dia], disp = a.total.DISPONIVEL?.[dia];
              const uso = cap ? ((real || 0) / cap) * 100 : null;
              const cor = uso == null ? "#94a3b8" : uso > 100 ? "#e11d48" : uso >= 90 ? "#f59e0b" : "#10b981";
              return (
                <Cartao key={dia} className="!p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{diaSemana(dia)} · {ddmm(dia)}</p>
                  <p className="mt-1 font-mono text-[clamp(1.3rem,2.2vw,1.9rem)] font-semibold tabular-nums">
                    {fmt(real)}<span className="text-base text-slate-400"> / {fmt(cap)}</span>
                  </p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-500/15">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, uso ?? 0)}%`, background: cor }} />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    {uso == null ? "sem capacidade" : `${Math.round(uso)}% da capacidade`} ·{" "}
                    <b className={(disp ?? 0) < 0 ? "text-rose-600 dark:text-rose-400" : ""}>desvio {desvio(disp)}</b>
                  </p>
                </Cartao>
              );
            })}
          </div>
          {/* mapa de calor por departamento (do desvio para o melhor) */}
          <Cartao className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-separate border-spacing-1 text-sm tabular-nums">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-2 py-1 text-left font-semibold">Departamento · agendado, capacidade e desvio</th>
                  {dias.map((dia) => <th key={dia} className="px-2 py-1 text-center font-semibold">{ddmm(dia)}</th>)}
                </tr>
              </thead>
              <tbody>
                {la.deptos.map((d) => (
                  <tr key={d.nome}>
                    <td className="px-2 py-1.5 font-semibold">{titulo(d.nome)}</td>
                    {dias.map((dia) => {
                      const disp = d.v.DISPONIVEL?.[dia], cap = d.v.CAPACIDADE?.[dia], real = d.v.REALIZADO?.[dia];
                      return (
                        <td key={dia} title={`Capacidade ${fmt(cap)} · realizado ${fmt(real)}`}
                          className={`rounded-lg px-2 py-1.5 text-center font-mono font-semibold ${cel(disp, cap)}`}>
                          <span className="block text-lg leading-tight">{real == null ? "—" : fmt(real)}</span>
                          {(cap != null || disp != null) && (
                            <>
                              <span className="mt-1 block text-[13px] font-medium leading-tight opacity-85">cap {fmt(cap)}</span>
                              <span className="block text-[13px] font-bold leading-tight">desvio {desvio(disp)}</span>
                            </>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {/* <p className="mt-2 text-xs text-slate-500">Número grande: agendado. Embaixo: capacidade e desvio (capacidade − agendado; negativo = agendado acima da capacidade). Vermelho: acima da capacidade · amarelo: sobra até 10% da capacidade.</p> */}
          </Cartao>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ 3) ocupação

function SlideOcupacao({ cd, o, sub, itens, onSub }: {
  cd: number; o: OcupacaoCd | null; sub: string | null; itens: ItensResposta | null | undefined; onSub: (s: string) => void;
}) {
  if (!o) return <><Titulo etapa="ocup" cd={cd} /><Vazio>Carregando a ocupação…</Vazio></>;
  return (
    <>
      <Titulo etapa="ocup" cd={cd} />
      {!o.subs.length && <Vazio>Sem ocupação da pauta neste CD.</Vazio>}
      {o.subs.length > 0 && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Cartao className="!p-4"><Numero valor={fmt(o.t.cap)} rotulo="capacidade" /></Cartao>
            <Cartao className="!p-4"><Numero valor={fmt(o.t.oc)} rotulo="ocupada" /></Cartao>
            <Cartao className="!p-4"><Numero valor={fmt(o.t.lv)} rotulo="livre" /></Cartao>
            <Cartao className="!p-4"><Numero valor={fmt(o.t.bq)} rotulo="bloqueada" /></Cartao>
            <Cartao className="!p-4 col-span-2 md:col-span-1"><Numero valor={fmtP(o.pct)} rotulo={`ocupação · ${ddmm(o.data)}`} cor={corOcup(o.pct)} /></Cartao>
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <Cartao>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Subcategorias (da mais ocupada) · clique para ver os itens</p>
              <div className="space-y-1">
                {o.subs.map((s) => (
                  <button key={s.n} type="button" onClick={() => onSub(s.n)} aria-pressed={sub === s.n}
                    className={`grid w-full grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 rounded-lg px-2 py-1 text-left transition-colors cursor-pointer ${sub === s.n ? "bg-blue-500/10 ring-1 ring-blue-500/40" : "hover:bg-slate-500/10"}`}>
                    <span className="truncate text-sm font-medium" title={s.n}>{titulo(s.n)}</span>
                    <div className="relative h-3 overflow-hidden rounded-full bg-slate-500/15">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, s.pct ?? 0)}%`, background: corOcup(s.pct) }} />
                      <div className="absolute inset-y-0 w-px bg-slate-500/50" style={{ left: `${LIMITE_ATENCAO}%` }} />
                      <div className="absolute inset-y-0 w-px bg-rose-500/70" style={{ left: `${LIMITE_CRITICO}%` }} />
                    </div>
                    <span className="w-24 text-right font-mono text-sm font-semibold" style={{ color: corOcup(s.pct) }}>
                      {fmtP(s.pct)} <span className="block text-[12px] font-normal text-slate-500">{fmt(s.lv)} livres</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">Marcas: {LIMITE_ATENCAO}% atenção · {LIMITE_CRITICO}% crítico.</p>
            </Cartao>
            <Cartao>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Itens com mais pallets em {sub ? titulo(sub) : "—"}
              </p>
              {itens === undefined || itens === null ? (
                <p className="text-sm text-slate-500">{itens === null ? "Carregando itens…" : "Sem arquivo de itens."}</p>
              ) : !itens.itens.length ? (
                <p className="text-sm text-slate-500">Sem itens desta subcategoria no arquivo de {itens.data ? ddmm(itens.data) : "hoje"}.</p>
              ) : (
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-slate-500">
                      <th className="py-1 text-left font-semibold">Item</th>
                      <th className="py-1 text-right font-semibold">Pallets</th>
                      <th className="py-1 text-right font-semibold">Caixas</th>
                      <th className="py-1 text-right font-semibold">Cob. dias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.itens.map((it) => {
                      const parado = !it.coberturaInfinita && (it.coberturaDias ?? 0) > COBERTURA_ALTA;
                      return (
                        <tr key={it.plu} className="border-t border-slate-500/10">
                          <td className="py-1.5 pr-2"><span className="font-mono text-xs text-slate-500">{it.plu}</span> {it.descricao}</td>
                          <td className="py-1.5 text-right font-mono font-semibold">{fmt(it.qtdPallet)}</td>
                          <td className="py-1.5 text-right font-mono">{fmt(it.qtdCaixa)}</td>
                          <td className="py-1.5 text-right">
                            <span className={`font-mono ${parado ? "rounded bg-amber-400/25 px-1.5 font-semibold text-amber-800 dark:text-amber-300" : ""}`}>
                              {it.coberturaInfinita ? "—" : fmt(it.coberturaDias)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {/* {itens?.itens.length ? (
                <p className="mt-2 text-xs text-slate-500">
                  {fmt(itens.totalPallets)} pallets em {fmt(itens.totalItens)} itens na subcategoria · destaque: cobertura acima de {COBERTURA_ALTA} dias · "—" = sem cobertura no arquivo.
                </p>
              ) : null} */}
            </Cartao>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ 4) transferências

/**
 * Cargas em aberto do CD: a receber (ele é o destino) ou a expedir (ele é a origem), do Painel de Cargas Regionais.
 * Cartões de situação e de elo filtram a matriz (situação × dia de faturamento por CD parceiro, com os elos abrindo).
 */
function SlideTransferencias({ cd, tr, erro, atualizadoEm }: {
  cd: number; tr: Record<Sentido, Carga[]>; erro: string | null; atualizadoEm: string | null;
}) {
  const [sentido, setSentido] = useState<Sentido>(tr.receber.length || !tr.expedir.length ? "receber" : "expedir");
  const [filtroStatus, setFiltroStatus] = useState<Status | null>(null);
  const [filtroElo, setFiltroElo] = useState<string | null>(null);
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const todas = tr[sentido];
  const filtradas = todas.filter((c) => (!filtroStatus || c.status === filtroStatus) && (!filtroElo || c.elo === filtroElo));
  const dias = diasDeFaturamento(todas);
  const cols = STATUS.filter((st) => st.v !== "gray" || todas.some((c) => c.status === "gray"));
  const parceiro = (c: Carga) => (sentido === "receber" ? c.nomeOrigem : c.nomeDestino);
  const parceiros = [...new Set(filtradas.map(parceiro))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const conta = (cs: Carga[], st: Status, d: number | null) => cs.filter((c) => c.status === st && c.faturamento === d).length;
  const pct = (n: number) => (todas.length ? `${((n / todas.length) * 100).toFixed(1).replace(".", ",")}% do total` : "");
  const trocarSentido = (s: Sentido) => { setSentido(s); setFiltroStatus(null); setFiltroElo(null); setAbertos(new Set()); };
  const alternar = (p: string) => setAbertos((x) => { const n = new Set(x); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const ddmmSerial = (d: number | null) => (d == null ? "s/ data" : ddmm(isoDoSerial(d)));

  const linha = (cs: Carga[], rotulo: React.ReactNode, chave: string, total = false) => (
    <tr key={chave} className={total ? "border-t border-slate-500/20" : ""}>
      {rotulo}
      {cols.map((st) => dias.map((d) => {
        const n = conta(cs, st.v, d);
        return (
          <td key={`${st.v}${d}`} className="px-1 py-1.5 text-center font-mono text-[15px] font-semibold" style={{ color: n ? st.cor : undefined }}>
            {n || ""}
          </td>
        );
      }))}
      <td className="px-2 py-1.5 text-center font-mono font-bold">{cs.length}</td>
    </tr>
  );

  return (
    <>
      <Titulo etapa="transf" cd={cd} />
      {erro && !todas.length ? <Vazio>{erro}</Vazio> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl bg-slate-500/10 p-1" role="tablist" aria-label="Sentido">
              {(["receber", "expedir"] as Sentido[]).map((s) => (
                <button key={s} type="button" role="tab" aria-selected={sentido === s} onClick={() => trocarSentido(s)}
                  className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${sentido === s ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"}`}>
                  {s === "receber" ? "A receber" : "A expedir"} <span className="ml-1 font-mono">{tr[s].length}</span>
                </button>
              ))}
            </div>
            {/* <span className="text-xs text-slate-500">
              {sentido === "receber" ? `CD ${cd} como destino` : `CD ${cd} como origem`} · cargas em aberto
              {atualizadoEm ? ` · base de ${atualizadoEm}` : ""}
            </span> */}
            {(filtroStatus || filtroElo) && (
              <button type="button" onClick={() => { setFiltroStatus(null); setFiltroElo(null); }}
                className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-xs font-semibold hover:bg-slate-500/20 cursor-pointer">limpar filtro</button>
            )}
          </div>

          {!todas.length ? <Vazio ok>Nenhuma carga em aberto {sentido === "receber" ? "a receber" : "a expedir"}.</Vazio> : (
            <>
              {/* situação */}
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
                {[{ v: null as Status | null, t: "Total de cargas", cor: "#2563eb", n: todas.length, sub: "cargas em aberto" },
                  ...STATUS.filter((st) => st.v !== "gray").map((st) => ({ v: st.v as Status | null, t: st.t === "Atrasada" ? "Atrasadas" : st.t === "Atenção" ? "Em atenção" : st.t, cor: st.cor, n: todas.filter((c) => c.status === st.v).length, sub: "" }))]
                  .map((k) => {
                    const on = filtroStatus === k.v && k.v != null;
                    return (
                      <button key={k.t} type="button" onClick={() => setFiltroStatus(k.v && filtroStatus !== k.v ? k.v : null)}
                        className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition-colors dark:bg-slate-900 cursor-pointer ${on ? "ring-2" : "border-slate-500/10"}`}
                        style={{ borderColor: on ? k.cor : undefined, ["--tw-ring-color" as any]: k.cor }}>
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k.t}</div>
                        <div className="mt-1 font-mono text-[clamp(1.6rem,2.8vw,2.4rem)] font-semibold leading-none" style={{ color: k.cor }}>{k.n}</div>
                        <div className="mt-1 text-xs text-slate-500">{k.sub || pct(k.n)}</div>
                      </button>
                    );
                  })}
                <div className="flex flex-col justify-center gap-1.5 rounded-2xl border border-slate-500/10 bg-white p-3 text-xs shadow-sm dark:bg-slate-900">
                  {[["No CD", todas.filter((c) => indiceElo(c.elo) !== 3).length],
                    ["Em trânsito", todas.filter((c) => indiceElo(c.elo) === 3).length],
                    ["Sem classificação", todas.filter((c) => c.status === "gray").length]].map(([t, n]) => (
                    <div key={t as string} className="flex justify-between gap-2"><span className="font-semibold uppercase tracking-wide text-slate-500">{t}</span><b className="font-mono">{n}</b></div>
                  ))}
                </div>
              </div>

              {/* elos */}
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
                {ELOS.map((e, i) => {
                  const n = todas.filter((c) => (!filtroStatus || c.status === filtroStatus) && c.elo === e).length;
                  const on = filtroElo === e;
                  return (
                    <button key={e} type="button" onClick={() => setFiltroElo(on ? null : e)}
                      className={`flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left shadow-sm dark:bg-slate-900 cursor-pointer ${on ? "border-blue-500 ring-1 ring-blue-500" : "border-slate-500/10 hover:bg-slate-500/5"}`}>
                      <span className="text-sm text-slate-600 dark:text-slate-300">{NOME_ELO[i]}</span>
                      <span className="font-mono text-xl font-semibold">{n}</span>
                    </button>
                  );
                })}
              </div>

              {/* matriz: situação × dia de faturamento por CD parceiro */}
              <div className="overflow-x-auto rounded-2xl border border-slate-500/10 bg-white shadow-sm dark:bg-slate-900">
                <table className="w-full border-collapse text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="sticky left-0 z-10 min-w-[200px] bg-white px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                        {sentido === "receber" ? "CD de origem" : "CD de destino"}
                      </th>
                      {cols.map((st) => (
                        <th key={st.v} colSpan={dias.length} className="px-2 py-1.5 text-center text-xs font-bold uppercase tracking-wide text-white" style={{ background: st.cor }}>
                          {st.t}
                        </th>
                      ))}
                      <th rowSpan={2} className="bg-blue-600 px-3 py-1.5 text-center text-xs font-bold uppercase text-white">Total</th>
                    </tr>
                    <tr className="text-[13px] text-slate-500">
                      {cols.map((st) => dias.map((d) => <th key={`${st.v}${d}`} className="px-1 py-1 font-mono font-medium">{ddmmSerial(d)}</th>))}
                    </tr>
                  </thead>
                  <tbody>
                    {parceiros.map((p) => {
                      const cs = filtradas.filter((c) => parceiro(c) === p);
                      const aberto = abertos.has(p);
                      return (
                        <React.Fragment key={p}>
                          {linha(cs, (
                            <th className="sticky left-0 z-10 bg-white px-3 py-1.5 text-left text-[15px] font-semibold dark:bg-slate-900">
                              <button type="button" onClick={() => alternar(p)} className="flex items-center gap-2 cursor-pointer" aria-expanded={aberto}>
                                <span className="flex h-5 w-5 items-center justify-center rounded border border-blue-500/50 font-mono text-xs text-blue-600 dark:text-blue-400">{aberto ? "−" : "+"}</span>
                                {p}
                              </button>
                            </th>
                          ), `t-${p}`, true)}
                          {aberto && ELOS.map((e, i) => {
                            const ce = cs.filter((c) => c.elo === e);
                            return ce.length ? linha(ce, (
                              <td className="sticky left-0 z-10 bg-white py-1 pl-10 pr-3 text-[14px] text-slate-500 dark:bg-slate-900">↳ {NOME_ELO[i]}</td>
                            ), `e-${p}-${e}`) : null;
                          })}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    {linha(filtradas, <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left text-xs font-bold uppercase dark:bg-slate-900">Total</th>, "total", true)}
                  </tfoot>
                </table>
              </div>
              {/* <p className="text-xs text-slate-500">
                Colunas: dia de faturamento. Situação pelo prazo total e de produção de cada origem → destino (+1 dia para faturamento em
                quinta ou sexta), como no Painel de Cargas Regionais. Clique no + para abrir os elos do CD; nos cartões, para filtrar.
              </p> */}
            </>
          )}
        </div>
      )}
    </>
  );
}

