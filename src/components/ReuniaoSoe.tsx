import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../services/api";
import Apresentacao from "./reuniao/Apresentacao";
import { DIAS, cdsDaPauta, isoLocal, somaDias, type LinhaBacklog, type Pauta, type ValorAgenda } from "./reuniao/dados";

// ---------------------------------------------------------------------------
// Reunião S&OE (alinhamento diário): substitui os slides "Alinhamento Diario" (PGC e Perecíveis). A página é a própria
// apresentação (reuniao/Apresentacao.tsx): capa com os pontos de atenção e, por CD, backlog → agendas previstas →
// ocupação. Aqui só se carregam as agendas e o backlog do dia; regras de pauta e cálculos em reuniao/dados.ts.
// Fontes: /api/agendas/periodo, /api/backlog-recebimento/detalhe, /api/ocupacao/historico e /api/ocupacao/itens.
// ---------------------------------------------------------------------------

export default function ReuniaoSoe() {
  const hoje = isoLocal(new Date());
  const dias = useMemo(() => Array.from({ length: DIAS }, (_, i) => somaDias(hoje, i)), [hoje]);
  const [pauta, setPauta] = useState<Pauta>(() => {
    try {
      return localStorage.getItem("reuniao_soe_pauta") === "PER" ? "PER" : "PGC";
    } catch {
      return "PGC";
    }
  });
  const [agendas, setAgendas] = useState<ValorAgenda[]>([]);
  const [backlog, setBacklog] = useState<LinhaBacklog[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizado, setAtualizado] = useState<Date | null>(null);
  const [versao, setVersao] = useState(0); // muda a cada "atualizar": a apresentação relê a ocupação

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
      setAtualizado(new Date());
      setVersao((v) => v + 1);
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
  }, [pauta]);

  const cds = useMemo(() => cdsDaPauta(agendas, backlog, pauta), [agendas, backlog, pauta]);

  return (
    <Apresentacao key={`${pauta}-${versao}`} pauta={pauta} onPauta={setPauta} hoje={hoje} dias={dias} agendas={agendas}
      backlog={backlog} cds={carregando && !agendas.length ? [] : cds} carregando={carregando} erro={erro}
      atualizadoEm={atualizado} onAtualizar={() => void carregar()} />
  );
}
