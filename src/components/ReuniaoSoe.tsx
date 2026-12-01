import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, RefreshCw, X } from "lucide-react";
import { apiFetch } from "../services/api";

// ---------------------------------------------------------------------------
// Reunião S&OE (alinhamento diário): substitui os slides "Alinhamento Diario" (PGC e Perecíveis). Por CD:
//   Inbound: senhas em backlog (categoria → fornecedor) e agendas previstas dos próximos dias (total e por departamento);
//   Visão geral: ocupação do CD (totais e subcategorias).
// Fontes: /api/backlog-recebimento/detalhe, /api/agendas/periodo, /api/ocupacao/historico e /api/ocupacao/itens (PLUs).
// Pauta: departamento → PGC (NAL, OUTROS, PGC, N/A) ou Perecíveis (PERECIVEIS), pela tabela categoria × departamento.
// ---------------------------------------------------------------------------

type Pauta = "PGC" | "PER";

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toUpperCase();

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
const pautaDoDepartamento = (dep: string): Pauta => (DEPTO_DA_CATEGORIA[norm(dep)] === "PERECIVEIS" ? "PER" : "PGC");
/** Categoria do backlog (categoria final do arquivo) → pauta. */
const PERECIVEL_BACKLOG = /CARNE|AVES|FRIOS|LATICIN|PRATOS PRONTOS|PADARIA|PEIXARIA|F\.?\s?L\.?\s?V|SALSICHARIA|PERECIV|CONGELAD|RESFRIAD|HORTIFRUTI/;
const pautaDoBacklog = (cat: string): Pauta => (PERECIVEL_BACKLOG.test(norm(cat)) ? "PER" : "PGC");
/** Categoria da ocupação → pauta. */
const pautaDaOcupacao = (cat: string): Pauta => (/PERECIV|FLV/.test(norm(cat)) ? "PER" : "PGC");
/** Área externa (ex.: "Liquida 7801" no 1965): fica fora da visão geral, como no filtro "Externa = Não" do painel. */
const areaExterna = (cd: number, sub: string) => cd !== 7801 && /7801/.test(sub);

/** Ordem dos CDs na reunião (a dos slides); os demais com dados da pauta vêm depois. */
const ORDEM: Record<Pauta, number[]> = { PGC: [409, 1979, 1974, 1953, 1965], PER: [1942] };
const NOME_PAUTA: Record<Pauta, string> = { PGC: "PGC (Mercearia)", PER: "Perecíveis" };
const DIAS = 5;
const TIPOS = [
  { v: "CAPACIDADE", t: "1-Capacidade" },
  { v: "REALIZADO", t: "2-Realizado" },
  { v: "DISPONIVEL", t: "3-Disponível" },
  { v: "ADICIONAL", t: "4-Adicional" },
];

interface ValorAgenda { cd: number; departamento: string; tipo: string; data: string; valor: number }
interface LinhaBacklog { cd: number; categoria: string; fornecedor: string; nome: string; qtd: number }
interface ItemOcupacao { plu: string; descricao: string | null; categoria: string; subCategoria: string; qtdPallet: number; qtdCaixa: number | null; coberturaDias: number | null; coberturaInfinita: boolean }
interface ItensResposta { data: string | null; totalItens: number; totalPallets: number; totalCaixas: number; subCategorias: string[]; itens: ItemOcupacao[] }
/** Categorias da ocupação de cada pauta (o "Categoria Master" do arquivo de itens). */
const CATEGORIAS_OCUPACAO: Record<Pauta, string[]> = { PGC: ["Mercearia", "Bazar", "Insumos"], PER: ["Perecivel", "Flv"] };
const LIMITE_ITENS = 300;

interface OcupacaoLinha { dataOcupacao: string; categoria: string; subCategoria: string; qtdCapacidade: number; qtdOcupada: number; qtdLivre: number; qtdBloqueada: number | null }

const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fmt = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : Math.round(v).toLocaleString("pt-BR"));
const fmtP = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const titulo = (s: string) => (s.length <= 3 ? s : s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
const corPct = (p: number | null) => (p == null ? "" : p >= 90 ? "text-rose-600 dark:text-rose-400" : p > 70 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400");

interface Props {
  theme?: "light" | "dark";
}

export default function ReuniaoSoe({ theme = "dark" }: Props) {
  const isDark = theme === "dark";
  const hoje = isoLocal(new Date());
  const dias = Array.from({ length: DIAS }, (_, i) => somaDias(hoje, i));
  const [pauta, setPauta] = useState<Pauta>(() => {
    try {
      return localStorage.getItem("reuniao_soe_pauta") === "PER" ? "PER" : "PGC";
    } catch {
      return "PGC";
    }
  });
  const [agendas, setAgendas] = useState<ValorAgenda[]>([]);
  const [backlog, setBacklog] = useState<LinhaBacklog[]>([]);
  const [ocupacao, setOcupacao] = useState<Record<number, OcupacaoLinha[]>>({});
  const [cd, setCd] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizado, setAtualizado] = useState<Date | null>(null);
  const [telaCheia, setTelaCheia] = useState(false);
  // itens (PLU) da ocupação: subcategoria escolhida na tabela e busca
  const [sub, setSub] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [buscaAtiva, setBuscaAtiva] = useState("");
  const [itens, setItens] = useState<ItensResposta | null>(null);
  const [carregandoItens, setCarregandoItens] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [a, b] = await Promise.all([
        apiFetch(`/api/agendas/periodo?inicio=${hoje}&fim=${somaDias(hoje, DIAS - 1)}`),
        apiFetch(`/api/backlog-recebimento/detalhe?data=${hoje}`),
      ]);
      if (!a.ok || !b.ok) throw new Error(`agendas ${a.status} · backlog ${b.status}`);
      setAgendas(await a.json());
      setBacklog(await b.json());
      setOcupacao({});
      setAtualizado(new Date());
    } catch (e: any) {
      setErro(`Não consegui carregar os dados (${e.message}).`);
    } finally {
      setCarregando(false);
    }
  }, [hoje]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    try {
      localStorage.setItem("reuniao_soe_pauta", pauta);
    } catch {
      /* storage indisponível */
    }
    setCd(null); // cada pauta começa no primeiro CD dela
  }, [pauta]);

  // CDs da pauta: a ordem dos slides e depois quem tem agenda ou backlog da pauta
  const cds = useMemo(() => {
    const com = new Set<number>();
    agendas.forEach((v) => norm(v.departamento) !== "TOTAL GERAL" && pautaDoDepartamento(v.departamento) === pauta && com.add(v.cd));
    backlog.forEach((l) => pautaDoBacklog(l.categoria) === pauta && com.add(l.cd));
    const fixos = ORDEM[pauta];
    return [...fixos, ...[...com].filter((c) => !fixos.includes(c)).sort((a, b) => a - b)];
  }, [agendas, backlog, pauta]);

  useEffect(() => {
    if (cds.length && (cd == null || !cds.includes(cd))) setCd(cds[0]);
  }, [cds, cd]);

  // ocupação do CD: a foto mais recente dos últimos dias
  useEffect(() => {
    if (cd == null || ocupacao[cd]) return;
    (async () => {
      try {
        const r = await apiFetch(`/api/ocupacao/historico?cd=${cd}&inicio=${somaDias(hoje, -3)}&fim=${hoje}`);
        const linhas: OcupacaoLinha[] = r.ok ? await r.json() : [];
        setOcupacao((o) => ({ ...o, [cd]: linhas }));
      } catch {
        setOcupacao((o) => ({ ...o, [cd]: [] }));
      }
    })();
  }, [cd, hoje, ocupacao]);

  useEffect(() => {
    setSub(null);
    setBusca("");
    setBuscaAtiva("");
  }, [cd, pauta]);

  // busca com uma pequena espera para não consultar a cada letra
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca.trim()), 350);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    if (cd == null) return;
    let cancelado = false;
    (async () => {
      setCarregandoItens(true);
      try {
        const q = new URLSearchParams({ cd: String(cd), limite: String(LIMITE_ITENS) });
        CATEGORIAS_OCUPACAO[pauta].forEach((c) => q.append("categoria", c));
        if (sub) q.set("subCategoria", sub);
        if (buscaAtiva) q.set("busca", buscaAtiva);
        const r = await apiFetch(`/api/ocupacao/itens?${q}`);
        const j: ItensResposta | null = r.ok ? await r.json() : null;
        if (!cancelado) setItens(j);
      } catch {
        if (!cancelado) setItens(null);
      } finally {
        if (!cancelado) setCarregandoItens(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [cd, pauta, sub, buscaAtiva]);

  const idx = cd == null ? -1 : cds.indexOf(cd);
  const ir = useCallback((passo: number) => {
    if (!cds.length) return;
    setCd(cds[(Math.max(0, idx) + passo + cds.length) % cds.length]);
  }, [cds, idx]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (alvo && /INPUT|SELECT|TEXTAREA/.test(alvo.tagName)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") ir(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") ir(-1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ir]);

  useEffect(() => {
    const muda = () => setTelaCheia(document.fullscreenElement === raiz.current);
    document.addEventListener("fullscreenchange", muda);
    return () => document.removeEventListener("fullscreenchange", muda);
  }, []);
  const alternarTelaCheia = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void raiz.current?.requestFullscreen?.();
  };

  // -------------------------------------------------------------- dados do CD na pauta
  const agendaCd = useMemo(() => {
    if (cd == null) return { deptos: [] as { nome: string; v: Record<string, Record<string, number>> }[], total: {} as Record<string, Record<string, number>> };
    const porDepto = new Map<string, Record<string, Record<string, number>>>();
    agendas
      .filter((v) => v.cd === cd && norm(v.departamento) !== "TOTAL GERAL" && pautaDoDepartamento(v.departamento) === pauta)
      .forEach((v) => {
        const d = porDepto.get(v.departamento) || {};
        (d[v.tipo] ||= {})[v.data] = (d[v.tipo]?.[v.data] || 0) + v.valor;
        porDepto.set(v.departamento, d);
      });
    // disponível que não veio no arquivo = capacidade − realizado
    porDepto.forEach((d) => {
      dias.forEach((dia) => {
        if (d.DISPONIVEL?.[dia] == null && (d.CAPACIDADE?.[dia] != null || d.REALIZADO?.[dia] != null)) {
          (d.DISPONIVEL ||= {})[dia] = (d.CAPACIDADE?.[dia] || 0) - (d.REALIZADO?.[dia] || 0);
        }
      });
    });
    const total: Record<string, Record<string, number>> = {};
    porDepto.forEach((d) => TIPOS.forEach(({ v }) => dias.forEach((dia) => {
      if (d[v]?.[dia] != null) (total[v] ||= {})[dia] = (total[v]?.[dia] || 0) + d[v][dia];
    })));
    const deptos = [...porDepto.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([nome, v]) => ({ nome, v }));
    return { deptos, total };
  }, [agendas, cd, pauta, dias.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const backlogCd = useMemo(() => {
    const linhas = backlog.filter((l) => l.cd === cd && pautaDoBacklog(l.categoria) === pauta);
    const porCat = new Map<string, LinhaBacklog[]>();
    linhas.forEach((l) => porCat.set(l.categoria, [...(porCat.get(l.categoria) || []), l]));
    const cats = [...porCat.entries()]
      .map(([cat, ls]) => ({ cat, total: ls.reduce((s, l) => s + l.qtd, 0), ls: ls.sort((a, b) => b.qtd - a.qtd) }))
      .sort((a, b) => b.total - a.total);
    return { cats, total: cats.reduce((s, c) => s + c.total, 0) };
  }, [backlog, cd, pauta]);

  const ocupCd = useMemo(() => {
    const todas = cd != null ? ocupacao[cd] : undefined;
    if (!todas) return null;
    const ultima = todas.reduce((m, o) => (o.dataOcupacao > m ? o.dataOcupacao : m), "");
    const ls = todas.filter((o) => o.dataOcupacao === ultima && pautaDaOcupacao(o.categoria) === pauta && !areaExterna(cd!, o.subCategoria));
    const subs = [...new Set(ls.map((o) => o.subCategoria))].map((s) => {
      const x = ls.filter((o) => o.subCategoria === s);
      const cap = x.reduce((a, o) => a + (o.qtdCapacidade || 0), 0), oc = x.reduce((a, o) => a + (o.qtdOcupada || 0), 0);
      const lv = x.reduce((a, o) => a + (o.qtdLivre || 0), 0), bq = x.reduce((a, o) => a + (o.qtdBloqueada || 0), 0);
      return { n: s, cap, oc, lv, bq, pct: cap - bq > 0 ? (oc / (cap - bq)) * 100 : null };
    }).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
    const t = subs.reduce((a, s) => ({ cap: a.cap + s.cap, oc: a.oc + s.oc, lv: a.lv + s.lv, bq: a.bq + s.bq }), { cap: 0, oc: 0, lv: 0, bq: 0 });
    return { data: ultima, subs, t, pct: t.cap - t.bq > 0 ? (t.oc / (t.cap - t.bq)) * 100 : null };
  }, [ocupacao, cd, pauta]);

  // -------------------------------------------------------------- estilos
  const painel = "rounded-2xl bg-white/70 dark:bg-slate-900/60 p-4 sm:p-5 shadow-xs backdrop-blur-md";
  const btn = "inline-flex h-9 items-center gap-2 rounded-xl bg-slate-500/10 hover:bg-slate-500/15 text-slate-700 dark:text-slate-200 px-3.5 text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors";
  const seg = (on: boolean) => `px-4 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${on ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"}`;
  const cabTabela = "bg-blue-900 text-white text-[12px] font-semibold";
  const h2 = "mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-bold uppercase tracking-wide";

  const celDisp = (v: number | undefined) =>
    v == null ? "" : v < 0 ? "bg-rose-600 text-white font-semibold" : "";

  return (
    <div ref={raiz} className={`w-full flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 text-slate-900 dark:text-slate-100 ${telaCheia ? (isDark ? "bg-slate-950" : "bg-slate-100") : ""}`}>
      <div className="max-w-[1760px] mx-auto w-full space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Reunião S&OE · alinhamento diário</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {NOME_PAUTA[pauta]} · {new Date(`${hoje}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" })}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-500/10" role="tablist" aria-label="Pauta">
              {(["PGC", "PER"] as Pauta[]).map((p) => (
                <button key={p} type="button" role="tab" aria-selected={pauta === p} className={seg(pauta === p)} onClick={() => setPauta(p)}>
                  {NOME_PAUTA[p]}
                </button>
              ))}
            </div>
            <button type="button" className={btn} onClick={() => void carregar()} disabled={carregando}>
              <RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} />
              {atualizado ? atualizado.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "Atualizar"}
            </button>
            <button type="button" className={btn} onClick={alternarTelaCheia} title="Apresentar em tela cheia (setas ← → trocam o CD)">
              {telaCheia ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              {telaCheia ? "Sair" : "Apresentar"}
            </button>
          </div>
        </header>

        {erro && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            <span>{erro}</span>
            <button type="button" onClick={() => setErro(null)} aria-label="Fechar" className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* CDs da pauta */}
        <nav className="flex flex-wrap items-center gap-2" aria-label="CDs">
          <button type="button" className={btn} onClick={() => ir(-1)} aria-label="CD anterior"><ChevronLeft className="h-4 w-4" /></button>
          {cds.map((c) => (
            <button key={c} type="button" onClick={() => setCd(c)} aria-current={c === cd}
              className={`h-9 rounded-xl px-3.5 font-mono text-sm font-semibold transition-colors cursor-pointer ${c === cd ? "bg-blue-600 text-white" : "bg-slate-500/10 hover:bg-slate-500/15"}`}>
              CD {c}
            </button>
          ))}
          <button type="button" className={btn} onClick={() => ir(1)} aria-label="Próximo CD"><ChevronRight className="h-4 w-4" /></button>
          <span className="text-xs text-slate-500 dark:text-slate-400">{idx >= 0 ? `${idx + 1} de ${cds.length}` : ""} · setas ← → trocam o CD</span>
        </nav>

        {cd != null && (
          <>
            {/* INBOUND */}
            <section className={painel}>
              <h2 className={h2}>Inbound {cd}</h2>
              <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                <div>
                  <p className="mb-2 text-sm font-semibold">
                    Senhas backlog <span className={`ml-1 font-mono text-2xl ${backlogCd.total ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>{backlogCd.total}</span>
                  </p>
                  {backlogCd.cats.length ? (
                    <table className="w-full text-[13px] tabular-nums">
                      <thead>
                        <tr className={cabTabela}><th className="px-2 py-1.5 text-left">Categoria final</th><th className="px-2 py-1.5 text-right"># Senha</th></tr>
                      </thead>
                      <tbody>
                        {backlogCd.cats.map((c) => (
                          <React.Fragment key={c.cat}>
                            <tr className="border-t border-slate-500/15 font-bold"><td className="px-2 py-1">{c.cat}</td><td className="px-2 py-1 text-right">{c.total}</td></tr>
                            {c.ls.map((l) => (
                              <tr key={l.fornecedor}><td className="py-0.5 pl-6 pr-2 text-slate-600 dark:text-slate-300">{l.fornecedor}</td><td className="px-2 py-0.5 text-right">{l.qtd}</td></tr>
                            ))}
                          </React.Fragment>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-500/30 font-bold"><td className="px-2 py-1.5">Total</td><td className="px-2 py-1.5 text-right">{backlogCd.total}</td></tr>
                      </tfoot>
                    </table>
                  ) : (
                    <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">Sem senhas em backlog hoje.</p>
                  )}
                </div>

                <div>
                  <p className="mb-2 text-sm font-semibold">Agendas previstas para a semana</p>
                  {agendaCd.deptos.length ? (
                    <div className="space-y-3 overflow-x-auto">
                      <table className="w-full min-w-[420px] text-[13px] tabular-nums">
                        <thead>
                          <tr className={cabTabela}><th className="px-2 py-1.5 text-left">Tipo</th>{dias.map((d) => <th key={d} className="px-2 py-1.5 text-right">{ddmm(d)}</th>)}</tr>
                        </thead>
                        <tbody>
                          {TIPOS.map(({ v, t }) => (
                            <tr key={v} className="border-t border-slate-500/10">
                              <td className="px-2 py-1">{t}</td>
                              {dias.map((d) => {
                                // adicional sem valor no arquivo, num dia com agenda: 0 (como nos slides)
                                const x = agendaCd.total[v]?.[d] ?? (v === "ADICIONAL" && agendaCd.total.CAPACIDADE?.[d] != null ? 0 : undefined);
                                return <td key={d} className={`px-2 py-1 text-right ${v === "DISPONIVEL" ? celDisp(x) : ""}`}>{x == null ? "" : fmt(x)}</td>;
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <table className="w-full min-w-[420px] text-[13px] tabular-nums">
                        <thead>
                          <tr className={cabTabela}><th className="px-2 py-1.5 text-left">Departamento</th>{dias.map((d) => <th key={d} className="px-2 py-1.5 text-right">{ddmm(d)}</th>)}</tr>
                        </thead>
                        <tbody>
                          {agendaCd.deptos.map(({ nome, v }) => (
                            <React.Fragment key={nome}>
                              <tr className="border-t border-slate-500/15"><td colSpan={dias.length + 1} className="px-2 pt-1.5 font-bold">{nome}</td></tr>
                              {TIPOS.slice(0, 3).map(({ v: tp, t }) => (
                                <tr key={tp}>
                                  <td className="py-0.5 pl-5 pr-2 text-slate-600 dark:text-slate-300">{t}</td>
                                  {dias.map((d) => {
                                    const x = v[tp]?.[d];
                                    return <td key={d} className={`px-2 py-0.5 text-right ${tp === "DISPONIVEL" ? celDisp(x) : ""}`}>{x == null ? "" : fmt(x)}</td>;
                                  })}
                                </tr>
                              ))}
                            </React.Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-500">Sem agenda importada da pauta {NOME_PAUTA[pauta]} para o CD {cd} nos próximos dias.</p>
                  )}
                </div>
              </div>
            </section>

            {/* VISÃO GERAL (OCUPAÇÃO) */}
            <section className={painel}>
              <h2 className={h2}>
                Visão geral CD{cd}
                {ocupCd?.data && <span className="text-xs font-medium normal-case tracking-normal text-slate-500">ocupação de {ddmm(ocupCd.data)}</span>}
              </h2>
              {!ocupCd ? (
                <p className="text-sm text-slate-500">Carregando ocupação…</p>
              ) : !ocupCd.subs.length ? (
                <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-500">Sem ocupação da pauta {NOME_PAUTA[pauta]} para o CD {cd}.</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[["Qtd capacidade", fmt(ocupCd.t.cap), ""], ["Qtd ocupada", fmt(ocupCd.t.oc), ""], ["Qtd livre", fmt(ocupCd.t.lv), ""], ["Qtd bloqueada", fmt(ocupCd.t.bq), ""], ["% ocupação", fmtP(ocupCd.pct), corPct(ocupCd.pct)]].map(([l, v, c]) => (
                      <div key={l} className="rounded-xl border border-slate-500/10 bg-white dark:bg-slate-900/70 px-3 py-3 text-center">
                        <div className={`font-mono text-2xl font-semibold tabular-nums ${c}`}>{v}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{l}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 grid gap-4 2xl:grid-cols-2">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-[13.5px] tabular-nums">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400">
                          {["Subcategoria", "Qtd capacidade", "Qtd ocupada", "Qtd livre", "Qtd bloqueada", "% ocupação ▾"].map((t, i) => (
                            <th key={t} className={`border-b border-slate-500/20 px-2 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{t}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ocupCd.subs.map((s) => (
                          <tr key={s.n} onClick={() => setSub(sub === s.n ? null : s.n)} title="Ver os itens desta subcategoria"
                            className={`cursor-pointer border-b border-slate-500/10 hover:bg-slate-500/5 ${sub === s.n ? "bg-blue-500/10" : ""}`}>
                            <td className="px-2 py-1.5">{titulo(s.n)}</td>
                            <td className="px-2 py-1.5 text-right">{fmt(s.cap)}</td>
                            <td className="px-2 py-1.5 text-right">{fmt(s.oc)}</td>
                            <td className="px-2 py-1.5 text-right">{fmt(s.lv)}</td>
                            <td className="px-2 py-1.5 text-right">{fmt(s.bq)}</td>
                            <td className={`px-2 py-1.5 text-right font-semibold ${corPct(s.pct)}`}>{fmtP(s.pct)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="cursor-pointer font-bold" onClick={() => setSub(null)} title="Ver todos os itens">
                          <td className="px-2 py-2">Total</td>
                          <td className="px-2 py-2 text-right">{fmt(ocupCd.t.cap)}</td>
                          <td className="px-2 py-2 text-right">{fmt(ocupCd.t.oc)}</td>
                          <td className="px-2 py-2 text-right">{fmt(ocupCd.t.lv)}</td>
                          <td className="px-2 py-2 text-right">{fmt(ocupCd.t.bq)}</td>
                          <td className={`px-2 py-2 text-right ${corPct(ocupCd.pct)}`}>{fmtP(ocupCd.pct)}</td>
                        </tr>
                      </tfoot>
                    </table>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Clique numa subcategoria para ver os itens dela; clique em Total para ver todos.</p>
                  </div>

                  {/* ITENS (PLU) */}
                  <div className="min-w-0">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">Itens · {sub ? titulo(sub) : "todas as subcategorias"}</span>
                      {sub && (
                        <button type="button" onClick={() => setSub(null)} className="rounded-md bg-slate-500/10 px-2 py-0.5 text-xs hover:bg-slate-500/20 cursor-pointer">
                          limpar
                        </button>
                      )}
                      <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar PLU ou descrição"
                        aria-label="Buscar item" className="ml-auto h-8 w-56 rounded-lg bg-slate-500/5 dark:bg-slate-500/10 px-2.5 text-xs border-0 focus:outline-none focus:ring-1 focus:ring-slate-400" />
                    </div>
                    {!itens || !itens.data ? (
                      <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-500">
                        {carregandoItens ? "Carregando itens…" : `Sem arquivo de itens para o CD ${cd}.`}
                      </p>
                    ) : (
                      <>
                        <div className={`max-h-[420px] overflow-auto ${carregandoItens ? "opacity-60" : ""}`}>
                          <table className="w-full min-w-[480px] text-[13px] tabular-nums">
                            <thead className="sticky top-0 bg-white dark:bg-slate-900">
                              <tr className="text-slate-500 dark:text-slate-400">
                                {["Plu & Descrição", "Qtd Pallet ▾", "Qtd Caixa", "Cob Dias"].map((t, i) => (
                                  <th key={t} className={`border-b border-slate-500/20 px-2 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{t}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {itens.itens.map((it) => (
                                <tr key={`${it.plu}-${it.subCategoria}`} className="border-b border-slate-500/10">
                                  <td className="px-2 py-1"><span className="font-mono">{it.plu}</span> - {it.descricao}</td>
                                  <td className="px-2 py-1 text-right">{fmt(it.qtdPallet)}</td>
                                  <td className="px-2 py-1 text-right">{fmt(it.qtdCaixa)}</td>
                                  <td className="px-2 py-1 text-right">{it.coberturaInfinita ? "Infinito" : fmt(it.coberturaDias)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="sticky bottom-0 bg-white dark:bg-slate-900">
                              <tr className="font-bold">
                                <td className="px-2 py-2">Total ({fmt(itens.totalItens)} itens)</td>
                                <td className="px-2 py-2 text-right">{fmt(itens.totalPallets)}</td>
                                <td className="px-2 py-2 text-right">{fmt(itens.totalCaixas)}</td>
                                <td />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Arquivo de {ddmm(itens.data)}
                          {itens.totalItens > itens.itens.length ? ` · mostrando os ${itens.itens.length} itens com mais pallets (use a busca para achar outro)` : ""}
                          {" · "}Infinito = item sem venda.
                        </p>
                      </>
                    )}
                  </div>
                  </div>
                </>
              )}
            </section>
          </>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Pauta pela tabela categoria × departamento: PGC = NAL, OUTROS, PGC e N/A; Perecíveis = PERECIVEIS. Departamento fora da tabela
          (ex.: IMPORTADOS) fica em PGC. Backlog: categorias de frios, carnes, laticínios, pratos prontos, padaria, peixaria, FLV e
          salsicharia vão para Perecíveis. Ocupação: Perecível e FLV em Perecíveis; o resto em PGC; área externa (Liquida 7801) fora.
        </p>
      </div>
    </div>
  );
}
