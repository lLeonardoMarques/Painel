import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Dimensionamento HC · Premissas — API /api/headcount do backend gestao-ppcp.
// Premissas por CD (categoria e cargo vazios = todos) e produtividade por mês de MEDIÇÃO: o mês M usa a medição
// de M - defasagem (padrão 2: outubro vale para dezembro). Todos veem; só o ADM edita.
// ---------------------------------------------------------------------------

interface Premissa { cd: number; categoria: string; cargo: string; item: string; valor: number }
interface CdPremissa { cd: number; ativo: boolean }
interface Produtividade { cd: number; categoria: string; processo: string; mes: string; valor: number }

const CARGOS = [
  { v: "CONFERENTE", t: "Conferente de recebimento" },
  { v: "SEPARADOR", t: "Operador de separação" },
  { v: "EMPILHADEIRA", t: "Operador de empilhadeira" },
];
const PROCESSOS = [
  { v: "RECEBIMENTO", t: "Conferência de recebimento", u: "pallets/h" },
  { v: "SEPARACAO", t: "Separação fracionada", u: "caixas/h" },
  { v: "ARMAZENAGEM", t: "Empilhadeira · armazenagem", u: "pallets/h" },
  { v: "RESSUPRIMENTO", t: "Empilhadeira · ressuprimento", u: "pallets/h" },
  { v: "PALLET_FECHADO", t: "Empilhadeira · pallet fechado", u: "pallets/h" },
];
const PERCENTUAIS = new Set(["ABSENTEISMO", "FERIAS"]);
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const somaMes = (iso: string, n: number) => {
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};
const mesCurto = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const hoje = new Date();
const MES_ATUAL = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
const nomeCat = (c: string) => (c ? c.charAt(0) + c.slice(1).toLowerCase() : "Todas (CD inteiro)");
const fmt = (v: number | undefined, pct: boolean) =>
  v == null ? "" : (pct ? +(v * 100).toFixed(2) : +v.toFixed(4)).toLocaleString("pt-BR");
const ler = (t: string) => {
  // "1.234,5" ou "6,5" (vírgula decimal) e também "6.5"
  const s = t.includes(",") ? t.trim().replace(/\./g, "").replace(",", ".") : t.trim();
  return s === "" ? null : Number(s);
};

interface Props {
  theme?: "light" | "dark";
  podeEditar?: boolean;
  showNotification?: (msg: string) => void;
}

async function chamar<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(`/api/headcount${path}`, init);
  if (!r.ok) {
    let msg = r.status === 403 ? "Só o ADM altera as premissas." : `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      msg = j.detail || msg;
    } catch {
      /* sem corpo */
    }
    throw new Error(msg);
  }
  return (await r.json()) as T;
}

/** Campo numérico que grava ao sair (vazio = remove). */
function Celula({ valor, pct, pode, onSalvar, dica, sufixo }: {
  valor?: number; pct?: boolean; pode: boolean; onSalvar: (v: number | null) => Promise<void>; dica?: string; sufixo?: string;
}) {
  const [texto, setTexto] = useState(fmt(valor, !!pct));
  const [estado, setEstado] = useState<"" | "salvando" | "erro">("");
  useEffect(() => setTexto(fmt(valor, !!pct)), [valor, pct]);
  const sair = async () => {
    if (texto === fmt(valor, !!pct)) return;
    const n = ler(texto);
    if (n != null && (Number.isNaN(n) || n < 0)) {
      setEstado("erro");
      return;
    }
    setEstado("salvando");
    try {
      await onSalvar(n == null ? null : pct ? n / 100 : n);
      setEstado("");
    } catch {
      setEstado("erro");
      setTexto(fmt(valor, !!pct));
    }
  };
  if (!pode) {
    return <span className="block px-2 text-right font-mono">{texto ? `${texto}${sufixo || ""}` : <span className="text-slate-400">—</span>}</span>;
  }
  return (
    <div className="relative">
      <input value={texto} inputMode="decimal" title={dica} placeholder={dica ? "—" : ""}
        onChange={(e) => setTexto(e.target.value)} onBlur={() => void sair()}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className={`h-8 w-full rounded-lg px-2 pr-6 text-right font-mono text-xs text-slate-800 dark:text-slate-100 border-0 focus:outline-none focus:ring-1 ${
          estado === "erro" ? "bg-red-500/10 focus:ring-red-400" : estado === "salvando" ? "bg-blue-500/10 focus:ring-blue-400" : "bg-slate-500/5 dark:bg-slate-500/10 focus:ring-slate-400"
        }`} />
      {sufixo && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">{sufixo}</span>}
    </div>
  );
}

export default function PremissasHC({ theme = "dark", podeEditar = false, showNotification }: Props) {
  const isDark = theme === "dark";
  const [cds, setCds] = useState<CdPremissa[]>([]);
  const [cd, setCd] = useState<number | null>(null);
  const [premissas, setPremissas] = useState<Premissa[]>([]);
  const [prods, setProds] = useState<Produtividade[]>([]);
  const [defasagem, setDefasagem] = useState(2);
  const [extras, setExtras] = useState<string[]>([]);
  const [novaCat, setNovaCat] = useState("");
  // última coluna = último mês fechado (o mês atual ainda está acontecendo)
  const [fimJanela, setFimJanela] = useState(somaMes(MES_ATUAL, -1));
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [lista, p] = await Promise.all([chamar<CdPremissa[]>("/premissas/cds"), chamar<{ defasagemProdutividadeMeses: number }>("/parametros")]);
        setCds(lista);
        setDefasagem(p.defasagemProdutividadeMeses);
        setCd((atual) => atual ?? (lista.some((c) => c.cd === 1965) ? 1965 : lista[0]?.cd ?? null));
      } catch (e: any) {
        setErro(e.message);
        setCarregando(false);
      }
    })();
  }, []);

  const carregar = useCallback(async () => {
    if (cd == null) return;
    setCarregando(true);
    setErro(null);
    try {
      const [p, pr] = await Promise.all([chamar<Premissa[]>(`/premissas?cd=${cd}`), chamar<Produtividade[]>(`/produtividades?cd=${cd}`)]);
      setPremissas(p);
      setProds(pr);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, [cd]);

  useEffect(() => {
    setExtras([]);
    void carregar();
  }, [carregar]);

  const valor = (categoria: string, cargo: string, item: string) =>
    premissas.find((p) => p.categoria === categoria && p.cargo === cargo && p.item === item)?.valor;
  const prod = (categoria: string, processo: string, mes: string) =>
    prods.find((p) => p.categoria === categoria && p.processo === processo && p.mes === mes)?.valor;

  const salvarPremissa = (categoria: string, cargo: string, item: string) => async (v: number | null) => {
    try {
      await chamar("/premissas", { method: "PUT", body: JSON.stringify({ cd, categoria, cargo, item, valor: v }) });
      setPremissas((ps) => {
        const resto = ps.filter((p) => !(p.categoria === categoria && p.cargo === cargo && p.item === item));
        return v == null ? resto : [...resto, { cd: cd!, categoria, cargo, item, valor: v }];
      });
    } catch (e: any) {
      setErro(e.message);
      throw e;
    }
  };
  const salvarProd = (categoria: string, processo: string, mes: string) => async (v: number | null) => {
    try {
      await chamar("/produtividades", { method: "PUT", body: JSON.stringify({ cd, categoria, processo, mes, valor: v }) });
      setProds((ps) => {
        const resto = ps.filter((p) => !(p.categoria === categoria && p.processo === processo && p.mes === mes));
        return v == null ? resto : [...resto, { cd: cd!, categoria, processo, mes, valor: v }];
      });
    } catch (e: any) {
      setErro(e.message);
      throw e;
    }
  };
  const ativo = cds.find((c) => c.cd === cd)?.ativo ?? true;
  const salvarAtivo = async (valor: boolean) => {
    try {
      await chamar("/premissas/cds", { method: "PUT", body: JSON.stringify({ cd, ativo: valor }) });
      setCds((l) => l.map((c) => (c.cd === cd ? { ...c, ativo: valor } : c)));
      showNotification?.(valor ? `✅ CD ${cd} volta a entrar no dimensionamento` : `✅ CD ${cd} fora do dimensionamento`);
    } catch (e: any) {
      setErro(e.message);
    }
  };
  const salvarDefasagem = async (n: number) => {
    try {
      await chamar("/parametros", { method: "PUT", body: JSON.stringify({ defasagemProdutividadeMeses: n }) });
      setDefasagem(n);
      showNotification?.(`✅ Produtividade medida num mês passa a valer ${n} mês(es) depois`);
    } catch (e: any) {
      setErro(e.message);
    }
  };

  const categorias = useMemo(() => {
    const s = new Set<string>([""]);
    premissas.forEach((p) => s.add(p.categoria));
    prods.forEach((p) => s.add(p.categoria));
    extras.forEach((c) => s.add(c));
    return [...s].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
  }, [premissas, prods, extras]);
  const meses = useMemo(() => Array.from({ length: 6 }, (_, i) => somaMes(fimJanela, i - 5)), [fimJanela]);
  const linhasProd = useMemo(
    () => categorias.flatMap((c) => PROCESSOS
      .filter((p) => c === "" || extras.includes(c) || prods.some((x) => x.categoria === c && x.processo === p.v))
      .map((p) => ({ c, p }))),
    [categorias, prods, extras]
  );

  const addCategoria = () => {
    const c = novaCat.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toUpperCase();
    if (c && !categorias.includes(c)) setExtras((x) => [...x, c]);
    setNovaCat("");
  };

  const painel = "rounded-2xl bg-white/70 dark:bg-slate-900/60 p-5 sm:p-6 shadow-xs backdrop-blur-md transition-colors";
  const campo = "h-[38px] rounded-xl bg-slate-500/5 dark:bg-slate-500/10 hover:bg-slate-500/10 dark:hover:bg-slate-500/15 px-3.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400 border-0 cursor-pointer";
  const rot = "mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300";
  const btn = "inline-flex h-9 items-center gap-2 rounded-xl bg-slate-500/10 hover:bg-slate-500/15 text-slate-700 dark:text-slate-200 px-3.5 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors";
  const th = "px-2 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 select-none";
  const td = "px-1.5 py-1.5";
  const linha = "bg-slate-500/[0.03] dark:bg-slate-500/[0.06]";
  const optCls = isDark ? "bg-slate-900 text-slate-100" : "";
  const h2 = "text-sm font-semibold";
  const nota = "mt-1 text-xs text-slate-500 dark:text-slate-400";

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 text-slate-900 dark:text-slate-100">
      <div className="max-w-[1760px] mx-auto w-full space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Dimensionamento HC</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Premissas</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Valores usados no cálculo de conferentes, separadores e operadores de empilhadeira.
              {podeEditar ? " Edite e saia do campo para gravar; campo vazio volta a usar o valor geral." : " Só o ADM altera."}
            </p>
          </div>
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="hc-cd" className={rot}>CD</label>
              <select id="hc-cd" value={cd ?? ""} onChange={(e) => setCd(Number(e.target.value))} className={campo}>
                {cds.map((c) => <option key={c.cd} value={c.cd} className={optCls}>{c.cd}{c.ativo ? "" : " (fora do cálculo)"}</option>)}
              </select>
            </div>
            <button type="button" className={btn} onClick={() => void carregar()} disabled={carregando} aria-label="Atualizar">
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

        {cd != null && (
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs ${ativo ? "bg-slate-500/5 text-slate-600 dark:text-slate-300" : "bg-amber-500/10 text-amber-800 dark:text-amber-300"}`}>
            <span>
              {ativo
                ? `O CD ${cd} entra no dimensionamento (tela Projeção × quadro).`
                : `O CD ${cd} está fora do dimensionamento: não aparece na tela Projeção × quadro. As premissas ficam guardadas.`}
            </span>
            {podeEditar && (
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input type="checkbox" checked={ativo} onChange={(e) => void salvarAtivo(e.target.checked)} className="h-4 w-4 accent-blue-600" />
                Entra no dimensionamento
              </label>
            )}
          </div>
        )}

        {cd != null && (
          <>
            <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
              <section className={painel}>
                <h2 className={h2}>CD {cd}</h2>
                <p className={nota}>Valem para todos os cargos e categorias.</p>
                <table className="mt-3 w-full text-xs border-separate border-spacing-y-1">
                  <tbody>
                    {[
                      { item: "FERIAS", t: "Férias", pct: true, s: "%" },
                      { item: "DIAS_RECEBIMENTO", t: "Dias trabalhados no recebimento (mês)", s: "d" },
                      { item: "DIAS_EXPEDICAO", t: "Dias trabalhados na expedição (mês)", s: "d" },
                    ].map((l) => (
                      <tr key={l.item} className={linha}>
                        <td className="px-3 py-1.5 rounded-l-xl">{l.t}</td>
                        <td className={`${td} w-32 rounded-r-xl`}>
                          <Celula valor={valor("", "", l.item)} pct={l.pct} sufixo={l.s} pode={podeEditar} onSalvar={salvarPremissa("", "", l.item)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <h2 className={`${h2} mt-6`}>Por cargo</h2>
                <p className={nota}>Jornada vazia: usa a da categoria (ao lado).</p>
                <table className="mt-3 w-full text-xs border-separate border-spacing-y-1">
                  <thead>
                    <tr><th className={`${th} text-left`}>Cargo</th><th className={`${th} text-right w-32`}>Absenteísmo</th><th className={`${th} text-right w-32`}>Jornada</th></tr>
                  </thead>
                  <tbody>
                    {CARGOS.map((c) => (
                      <tr key={c.v} className={linha}>
                        <td className="px-3 py-1.5 rounded-l-xl">{c.t}</td>
                        <td className={td}><Celula valor={valor("", c.v, "ABSENTEISMO")} pct sufixo="%" pode={podeEditar} onSalvar={salvarPremissa("", c.v, "ABSENTEISMO")} /></td>
                        <td className={`${td} rounded-r-xl`}><Celula valor={valor("", c.v, "HORAS_JORNADA")} sufixo="h" dica="usa a da categoria" pode={podeEditar} onSalvar={salvarPremissa("", c.v, "HORAS_JORNADA")} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className={painel}>
                <h2 className={h2}>Por categoria</h2>
                <p className={nota}>Categoria sem valor usa a linha "Todas (CD inteiro)".</p>
                <div className="overflow-x-auto">
                  <table className="mt-3 w-full min-w-[520px] text-xs border-separate border-spacing-y-1">
                    <thead>
                      <tr>
                        <th className={`${th} text-left`}>Categoria</th>
                        <th className={`${th} text-right w-32`}>Pallets / veículo</th>
                        <th className={`${th} text-right w-32`}>Caixas / pallet</th>
                        <th className={`${th} text-right w-32`}>Jornada</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categorias.map((c) => (
                        <tr key={c} className={linha}>
                          <td className={`px-3 py-1.5 rounded-l-xl ${c ? "" : "font-semibold"}`}>{nomeCat(c)}</td>
                          <td className={td}><Celula valor={valor(c, "", "PALLETS_POR_VEICULO")} pode={podeEditar} onSalvar={salvarPremissa(c, "", "PALLETS_POR_VEICULO")} /></td>
                          <td className={td}><Celula valor={valor(c, "", "CAIXAS_POR_PALLET")} pode={podeEditar} onSalvar={salvarPremissa(c, "", "CAIXAS_POR_PALLET")} /></td>
                          <td className={`${td} rounded-r-xl`}><Celula valor={valor(c, "", "HORAS_JORNADA")} sufixo="h" pode={podeEditar} onSalvar={salvarPremissa(c, "", "HORAS_JORNADA")} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {podeEditar && (
                  <div className="mt-3 flex items-center gap-2">
                    <input aria-label="Nova categoria" placeholder="Nova categoria (ex.: FLV)" value={novaCat} onChange={(e) => setNovaCat(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addCategoria()}
                      className="h-9 w-56 rounded-xl bg-slate-500/5 dark:bg-slate-500/10 px-3 text-xs border-0 focus:outline-none focus:ring-1 focus:ring-slate-400" />
                    <button type="button" className={btn} onClick={addCategoria} disabled={!novaCat.trim()}><Plus className="h-3.5 w-3.5" /> Adicionar</button>
                  </div>
                )}
              </section>
            </div>

            <section className={painel}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className={h2}>Produtividade por hora</h2>
                  <p className={nota}>
                    Lance no mês em que foi medida. O dimensionamento de um mês usa a medição de {defasagem} mês(es) antes
                    {defasagem === 2 ? " (outubro vale para dezembro, porque novembro ainda está acontecendo)" : ""}; sem ela, a última anterior.
                  </p>
                </div>
                <div className="flex items-end gap-2">
                  {podeEditar && (
                    <div>
                      <label htmlFor="hc-defasagem" className={rot}>Usar a medição de</label>
                      <select id="hc-defasagem" value={defasagem} onChange={(e) => void salvarDefasagem(Number(e.target.value))} className={campo}>
                        {[0, 1, 2, 3].map((n) => <option key={n} value={n} className={optCls}>{n === 0 ? "o próprio mês" : `${n} mês(es) antes`}</option>)}
                      </select>
                    </div>
                  )}
                  <button type="button" className={btn} onClick={() => setFimJanela((m) => somaMes(m, -6))} aria-label="Meses anteriores"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" className={btn} onClick={() => setFimJanela((m) => somaMes(m, 6))} aria-label="Meses seguintes"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[960px] text-xs border-separate border-spacing-y-1">
                  <thead>
                    <tr>
                      <th className={`${th} text-left`}>Categoria</th>
                      <th className={`${th} text-left`}>Processo</th>
                      {meses.map((m) => (
                        <th key={m} className={`${th} text-right w-28 ${m >= MES_ATUAL ? "opacity-60" : ""}`}>
                          <div>{mesCurto(m)}</div>
                          <div className="mt-0.5 text-[10px] font-medium normal-case tracking-normal text-blue-600 dark:text-blue-400">usada em {mesCurto(somaMes(m, defasagem))}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {linhasProd.map(({ c, p }) => (
                      <tr key={`${c}|${p.v}`} className={linha}>
                        <td className={`px-3 py-1.5 rounded-l-xl ${c ? "" : "font-semibold"}`}>{nomeCat(c)}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">{p.t} <span className="text-slate-400">({p.u})</span></td>
                        {meses.map((m, i) => (
                          <td key={m} className={`${td} ${i === meses.length - 1 ? "rounded-r-xl" : ""}`}>
                            <Celula valor={prod(c, p.v, m)} pode={podeEditar} onSalvar={salvarProd(c, p.v, m)} />
                          </td>
                        ))}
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
