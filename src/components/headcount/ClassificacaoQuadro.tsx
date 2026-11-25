import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { apiFetch } from "../../services/api";

// ---------------------------------------------------------------------------
// Dimensionamento HC · Classificação (ADM) — API /api/headcount do backend gestao-ppcp.
// Cada combinação de cargo + setor + função dos arquivos recebe Atividade, Cargo Padrão, MOD/MOI e Produtivo.
// A regra geral vale para todos os CDs; um CD pode ter regra própria. Também mantém a de-para de códigos de CD.
// ---------------------------------------------------------------------------

interface Regra { cd: number; atividade: string; cargoPadrao: string; tipo: string; produtivo: boolean; categoria: string | null }
interface Combinacao {
  chave: string; descricaoCargo: string | null; descricaoSetor: string | null; descricaoFuncao: string | null;
  pessoas: number; pessoasPorCd: Record<string, number>; geral: Regra | null; porCd: Regra[];
}
interface DePara { codigoOrigem: string; cd: number; calcula: boolean; observacao: string | null }
interface Edicao { cd: number; atividade: string; cargoPadrao: string; tipo: string; produtivo: boolean; categoria: string }
type Filtro = "pendentes" | "todos" | "produtivos" | "nao-produtivos";

interface Props {
  theme?: "light" | "dark";
  showNotification?: (msg: string) => void;
}

async function chamar<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(`/api/headcount${path}`, init);
  if (!r.ok) {
    let msg = r.status === 403 ? "Só o ADM altera a classificação." : `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      msg = j.detail || msg;
    } catch {
      /* sem corpo */
    }
    throw new Error(msg);
  }
  return (r.status === 204 ? null : await r.json()) as T;
}

/** Regra do escopo (cd 0 = todos os CDs). */
const regraDe = (c: Combinacao, cd: number) => (cd ? c.porCd.find((r) => r.cd === cd) : c.geral) || null;
/** Valores da regra do escopo; sem regra própria do CD, parte da geral. */
const vazia = (c: Combinacao, cd = 0): Edicao => {
  const r = regraDe(c, cd) || c.geral;
  return {
    cd, atividade: r?.atividade || "", cargoPadrao: r?.cargoPadrao || "", tipo: r?.tipo || "MOD",
    produtivo: r?.produtivo ?? false, categoria: r?.categoria || "",
  };
};
const mudou = (c: Combinacao, e: Edicao) => {
  if (!regraDe(c, e.cd)) return true;
  const o = vazia(c, e.cd);
  return o.atividade !== e.atividade || o.cargoPadrao !== e.cargoPadrao || o.tipo !== e.tipo
    || o.produtivo !== e.produtivo || o.categoria !== e.categoria;
};

export default function ClassificacaoQuadro({ theme = "dark", showNotification }: Props) {
  const isDark = theme === "dark";
  const [aba, setAba] = useState<"cargos" | "cds">("cargos");
  const [combs, setCombs] = useState<Combinacao[]>([]);
  const [deParas, setDeParas] = useState<DePara[]>([]);
  const [edicoes, setEdicoes] = useState<Record<string, Edicao>>({});
  const [filtro, setFiltro] = useState<Filtro>("pendentes");
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [novoDePara, setNovoDePara] = useState({ codigoOrigem: "", cd: "", calcula: true, observacao: "" });

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [c, d] = await Promise.all([chamar<Combinacao[]>("/classificacoes"), chamar<DePara[]>("/de-para")]);
      setCombs(c);
      setDeParas(d);
      setEdicoes(Object.fromEntries(c.map((x) => [x.chave, vazia(x)])));
      if (!c.some((x) => !x.geral)) setFiltro((v) => (v === "pendentes" ? "todos" : v));
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const atividades = useMemo(() => [...new Set(combs.flatMap((c) => [c.geral, ...c.porCd]).filter(Boolean).map((r) => r!.atividade))].sort(), [combs]);
  const cargos = useMemo(() => [...new Set(combs.flatMap((c) => [c.geral, ...c.porCd]).filter(Boolean).map((r) => r!.cargoPadrao))].sort(), [combs]);
  const pendentes = combs.filter((c) => !c.geral).length;
  const visiveis = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return combs
      .filter((c) => filtro === "todos" || (filtro === "pendentes" ? !c.geral
        : !!c.geral && (filtro === "produtivos") === (c.geral.produtivo || c.porCd.some((r) => r.produtivo))))
      .filter((c) => !b || [c.descricaoCargo, c.descricaoSetor, c.descricaoFuncao, c.geral?.atividade].some((x) => (x || "").toLowerCase().includes(b)))
      .sort((a, b2) => (a.geral ? 1 : 0) - (b2.geral ? 1 : 0) || b2.pessoas - a.pessoas);
  }, [combs, filtro, busca]);

  const salvar = async (c: Combinacao) => {
    const e = edicoes[c.chave];
    if (!e.atividade.trim() || !e.cargoPadrao.trim()) {
      setErro("Preencha Atividade e Cargo padrão.");
      return;
    }
    setSalvando(c.chave);
    try {
      await chamar("/classificacoes", {
        method: "PUT",
        body: JSON.stringify({ cd: e.cd, chave: c.chave, atividade: e.atividade, cargoPadrao: e.cargoPadrao, tipo: e.tipo, produtivo: e.produtivo, categoria: e.categoria || null }),
      });
      showNotification?.(e.cd ? `✅ Regra salva só para o CD ${e.cd}` : "✅ Classificação salva para todos os CDs");
      await carregar();
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setSalvando(null);
    }
  };

  const removerDoCd = async (cd: number, chave: string) => {
    try {
      await chamar(`/classificacoes?cd=${cd}&chave=${encodeURIComponent(chave)}`, { method: "DELETE" });
      showNotification?.(`✅ Regra própria do CD ${cd} removida: vale a geral`);
      await carregar();
    } catch (err: any) {
      setErro(err.message);
    }
  };

  const salvarDePara = async (d: { codigoOrigem: string; cd: number; calcula: boolean; observacao: string | null }) => {
    try {
      await chamar("/de-para", { method: "PUT", body: JSON.stringify(d) });
      showNotification?.("✅ Código de CD salvo. Rode o robô do quadro de novo para aplicar.");
      setNovoDePara({ codigoOrigem: "", cd: "", calcula: true, observacao: "" });
      await carregar();
    } catch (err: any) {
      setErro(err.message);
    }
  };

  const painel = "rounded-2xl bg-white/70 dark:bg-slate-900/60 p-5 sm:p-6 shadow-xs backdrop-blur-md transition-colors";
  const campo = "h-8 w-full rounded-lg bg-slate-500/5 dark:bg-slate-500/10 px-2.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400 border-0";
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-xl bg-slate-500/10 hover:bg-slate-500/15 text-slate-700 dark:text-slate-200 px-3 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors";
  const btnPrimario = "inline-flex h-8 items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors";
  const th = "px-2.5 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 select-none text-left";
  const seg = (ativo: boolean) => `px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${ativo ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"}`;
  const optCls = isDark ? "bg-slate-900 text-slate-100" : "";

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 text-slate-900 dark:text-slate-100">
      <div className="max-w-[1760px] mx-auto w-full space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Dimensionamento HC</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Classificação</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Como cada cargo dos arquivos de quadro entra no dimensionamento.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-500/10" role="tablist">
              <button type="button" role="tab" aria-selected={aba === "cargos"} className={seg(aba === "cargos")} onClick={() => setAba("cargos")}>
                Cargos{pendentes ? ` (${pendentes} sem regra)` : ""}
              </button>
              <button type="button" role="tab" aria-selected={aba === "cds"} className={seg(aba === "cds")} onClick={() => setAba("cds")}>Códigos de CD</button>
            </div>
            <button type="button" className={btn} onClick={() => void carregar()} disabled={carregando}>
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

        {aba === "cargos" ? (
          <section className={painel}>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <input id="hc-busca" placeholder="Buscar cargo, setor, função ou atividade" value={busca} onChange={(e) => setBusca(e.target.value)}
                className={`${campo} h-9 max-w-sm`} />
              <select aria-label="Mostrar" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className={`${campo} h-9 w-auto cursor-pointer`}>
                <option value="pendentes" className={optCls}>Sem classificação</option>
                <option value="todos" className={optCls}>Todos os cargos</option>
                <option value="produtivos" className={optCls}>Produtivos</option>
                <option value="nao-produtivos" className={optCls}>Não produtivos</option>
              </select>
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">{visiveis.length} de {combs.length} combinações</span>
            </div>
            <datalist id="hc-atividades">{atividades.map((a) => <option key={a} value={a} />)}</datalist>
            <datalist id="hc-cargos">{cargos.map((a) => <option key={a} value={a} />)}</datalist>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1320px] text-xs border-separate border-spacing-y-1">
                <thead>
                  <tr>
                    <th className={`${th} rounded-l-xl`}>Cargo · setor · função (arquivo)</th>
                    <th className={th}>Pessoas por CD</th>
                    <th className={th}>Vale para</th>
                    <th className={th}>Atividade</th>
                    <th className={th}>Cargo padrão</th>
                    <th className={th}>Tipo</th>
                    <th className={th}>Produtivo</th>
                    <th className={th}>Categoria padrão</th>
                    <th className={`${th} rounded-r-xl`}></th>
                  </tr>
                </thead>
                <tbody>
                  {carregando && !combs.length ? (
                    <tr><td colSpan={9} className="py-10 text-center text-sm text-slate-500">Carregando…</td></tr>
                  ) : !visiveis.length ? (
                    <tr><td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                      {filtro === "pendentes" ? "Tudo classificado." : combs.length ? "Nada encontrado." : "Nenhum quadro importado ainda."}
                    </td></tr>
                  ) : visiveis.map((c) => {
                    const e = edicoes[c.chave] || vazia(c);
                    const escopo = (cd: number) => setEdicoes((x) => ({ ...x, [c.chave]: vazia(c, cd) }));
                    const set = (k: keyof Edicao, v: string | boolean) => setEdicoes((x) => ({ ...x, [c.chave]: { ...e, [k]: v } }));
                    return (
                      <tr key={c.chave} className={c.geral ? "bg-slate-500/[0.03] dark:bg-slate-500/[0.06]" : "bg-amber-500/10"}>
                        <td className="px-2.5 py-2 rounded-l-xl align-top">
                          <div className="font-medium">{c.descricaoCargo || "—"}</div>
                          <div className="text-slate-500 dark:text-slate-400">{c.descricaoSetor || "—"} · {c.descricaoFuncao || "—"}</div>
                          {c.porCd.map((r) => (
                            <div key={r.cd} className="mt-1 inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300"
                              title={`No CD ${r.cd} vale: ${r.atividade} · ${r.tipo}`}>
                              regra própria no {r.cd}: {r.atividade} · {r.tipo}
                              <button type="button" aria-label={`Remover regra própria do CD ${r.cd}`} className="cursor-pointer hover:text-red-600" onClick={() => void removerDoCd(r.cd, c.chave)}>
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </td>
                        <td className="px-2.5 py-2 align-top font-mono whitespace-nowrap">
                          {Object.entries(c.pessoasPorCd).map(([cd, n]) => <div key={cd}>{cd}: {n}</div>)}
                        </td>
                        <td className="px-1.5 py-2 align-top">
                          <select aria-label="Vale para" value={e.cd} onChange={(ev) => escopo(Number(ev.target.value))} className={`${campo} cursor-pointer`}>
                            <option value={0} className={optCls}>Todos os CDs</option>
                            {Object.keys(c.pessoasPorCd).map((cd) => <option key={cd} value={cd} className={optCls}>Só o CD {cd}</option>)}
                          </select>
                        </td>
                        <td className="px-1.5 py-2 align-top"><input list="hc-atividades" aria-label="Atividade" value={e.atividade} onChange={(ev) => set("atividade", ev.target.value)} className={campo} /></td>
                        <td className="px-1.5 py-2 align-top"><input list="hc-cargos" aria-label="Cargo padrão" value={e.cargoPadrao} onChange={(ev) => set("cargoPadrao", ev.target.value)} className={campo} /></td>
                        <td className="px-1.5 py-2 align-top">
                          <select aria-label="Tipo" value={e.tipo} onChange={(ev) => set("tipo", ev.target.value)} className={`${campo} cursor-pointer`}>
                            <option value="MOD" className={optCls}>MOD</option>
                            <option value="MOI" className={optCls}>MOI</option>
                          </select>
                        </td>
                        <td className="px-2.5 py-2 align-top">
                          <input type="checkbox" aria-label="Produtivo" checked={e.produtivo} onChange={(ev) => set("produtivo", ev.target.checked)} className="mt-2 h-4 w-4 accent-blue-600" />
                        </td>
                        <td className="px-1.5 py-2 align-top"><input aria-label="Categoria padrão" placeholder="do arquivo" value={e.categoria} onChange={(ev) => set("categoria", ev.target.value)} className={campo} /></td>
                        <td className="px-2.5 py-2 rounded-r-xl align-top">
                          <button type="button" className={btnPrimario} disabled={!mudou(c, e) || salvando === c.chave} onClick={() => void salvar(c)}>
                            <Save className="h-3.5 w-3.5" /> Salvar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              "Vale para": a regra de todos os CDs ou só de um CD (ex.: deixar um cargo fora da produção só num CD). "Categoria padrão" só é usada quando o arquivo do CD não traz a categoria (ex.: 930 e SP).
              A classificação vale na hora para o quadro de todos os meses, sem rodar o robô de novo.
            </p>
          </section>
        ) : (
          <section className={painel}>
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              Código que vem na coluna CD do arquivo → CD do sistema. Código numérico que não está aqui vale como ele mesmo.
              Depois de mudar, rode o robô do quadro de novo.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs border-separate border-spacing-y-1">
                <thead>
                  <tr>{["Código no arquivo", "CD do sistema", "Entra no dimensionamento", "Observação", ""].map((t) => <th key={t} className={th}>{t}</th>)}</tr>
                </thead>
                <tbody>
                  {deParas.map((d) => (
                    <tr key={d.codigoOrigem} className="bg-slate-500/[0.03] dark:bg-slate-500/[0.06]">
                      <td className="px-2.5 py-2 rounded-l-xl font-mono font-medium">{d.codigoOrigem}</td>
                      <td className="px-2.5 py-2 font-mono">{d.cd}</td>
                      <td className="px-2.5 py-2">
                        <input type="checkbox" aria-label={`${d.codigoOrigem} entra no dimensionamento`} checked={d.calcula}
                          onChange={(ev) => void salvarDePara({ ...d, calcula: ev.target.checked })} className="h-4 w-4 accent-blue-600" />
                      </td>
                      <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">{d.observacao || "—"}</td>
                      <td className="px-2.5 py-2 rounded-r-xl"></td>
                    </tr>
                  ))}
                  <tr>
                    <td className="px-1.5 py-2"><input aria-label="Novo código" placeholder="ex.: CD5" value={novoDePara.codigoOrigem} onChange={(e) => setNovoDePara((x) => ({ ...x, codigoOrigem: e.target.value }))} className={`${campo} font-mono`} /></td>
                    <td className="px-1.5 py-2"><input aria-label="CD do sistema" inputMode="numeric" placeholder="ex.: 1942" value={novoDePara.cd} onChange={(e) => setNovoDePara((x) => ({ ...x, cd: e.target.value.replace(/\D/g, "") }))} className={`${campo} font-mono`} /></td>
                    <td className="px-2.5 py-2"><input type="checkbox" aria-label="Novo código entra no dimensionamento" checked={novoDePara.calcula} onChange={(e) => setNovoDePara((x) => ({ ...x, calcula: e.target.checked }))} className="h-4 w-4 accent-blue-600" /></td>
                    <td className="px-1.5 py-2"><input aria-label="Observação" value={novoDePara.observacao} onChange={(e) => setNovoDePara((x) => ({ ...x, observacao: e.target.value }))} className={campo} /></td>
                    <td className="px-2.5 py-2">
                      <button type="button" className={btnPrimario} disabled={!novoDePara.codigoOrigem.trim() || !novoDePara.cd}
                        onClick={() => void salvarDePara({ codigoOrigem: novoDePara.codigoOrigem, cd: Number(novoDePara.cd), calcula: novoDePara.calcula, observacao: novoDePara.observacao || null })}>
                        <Plus className="h-3.5 w-3.5" /> Adicionar
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
