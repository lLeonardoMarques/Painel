// ---------------------------------------------------------------------------
// Transferências (Reunião S&OE): cargas do Painel de Cargas Regionais (api.php, pelo proxy /painel-cargas do Vite).
// A classificação (no prazo · atenção · atrasada) é a mesma do painel: prazo total e de produção por origem → destino
// (params), contados da data de faturamento, com +1 dia para faturamento em quinta ou sexta.
// Campos da carga: B/C = CD de origem (código/nome) · L/M = CD de destino · D = rota · F = faturamento · H = processo
// (vira o elo I pela tabela mapping) · O = emissão da NF · Q = chegada real. Datas = número de série do Excel.
// ---------------------------------------------------------------------------

export interface CargaApi { [k: string]: string | undefined }
export interface ParamApi { A: string; B: string; E?: string; F?: string; [k: string]: string | undefined }
export interface BaseCargas { rows: CargaApi[]; params: ParamApi[]; mapping: { A: string; B: string }[]; loaded?: string; filename?: string }

export type Status = "green" | "amber" | "red" | "gray";
export const STATUS: { v: Status; t: string; cor: string }[] = [
  { v: "green", t: "No prazo", cor: "#10b981" },
  { v: "amber", t: "Atenção", cor: "#f59e0b" },
  { v: "red", t: "Atrasada", cor: "#e11d48" },
  { v: "gray", t: "Sem classificação", cor: "#94a3b8" },
];
export const ELOS = ["Em Separação", "Alocação Veiculo", "Aguard. Saída da CD", "Em Transito", "Finalizada"];
export const NOME_ELO = ["Separação", "Alocação de veículo", "Aguardando saída", "Em trânsito", "Finalizada"];

export interface Carga {
  rota: string; veiculo: string;
  origem: number; nomeOrigem: string; destino: number; nomeDestino: string;
  elo: string; processo: string; faturamento: number | null;
  status: Status; motivo: string; saldo: number | null; vencimento: number | null; finalizada: boolean;
}

const DIA = 86400000, EPOCH = Date.UTC(1899, 11, 30);
const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const num = (v: unknown) => (v !== undefined && String(v).trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
/** AAAA-MM-DD → número de série (dias desde 30/12/1899, como o Excel). */
export const serial = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - EPOCH) / DIA);
export const isoDoSerial = (v: number) => new Date(EPOCH + Math.floor(v) * DIA).toISOString().slice(0, 10);
const dataBR = (v: number | null) => (v == null ? "—" : isoDoSerial(v).split("-").reverse().join("/"));

/** Carga da API → carga classificada na data de análise (ref, número de série). Mesma regra do painel de cargas. */
export function classificar(base: BaseCargas, ref: number): Carga[] {
  const prazos = new Map(base.params.map((p) => [`${Number(p.A)}-${Number(p.B)}`, p]));
  const eloDoProcesso = new Map(base.mapping.map((m) => [norm(m.A), m.B]));
  return base.rows.map((r) => {
    const elo = eloDoProcesso.get(norm(r.H)) || r.I || r.H || "Não informado";
    const p = prazos.get(`${Number(r.B)}-${Number(r.L)}`);
    const finalizada = norm(elo) === "finalizada";
    const fat = num(r.F);
    const baseTotal = p ? num(p.E) : null, baseProducao = p ? num(p.F) : null;
    const fimDeSemana = fat !== null && fat > 0 && [4, 5].includes(new Date(EPOCH + Math.floor(fat) * DIA).getUTCDay()) ? 1 : 0;
    const total = baseTotal !== null && baseTotal >= 0 ? baseTotal + fimDeSemana : baseTotal;
    const producao = baseProducao !== null && baseProducao >= 0 ? baseProducao + fimDeSemana : baseProducao;
    let vencimento: number | null = null, saldo: number | null = null, status: Status = "gray", motivo = "";
    if (!p) motivo = "Origem/destino sem parâmetro";
    else if (fat === null || fat <= 0) motivo = "Faturamento ausente ou inválido";
    else if (total === null || total < 0) motivo = "Prazo total ausente ou inválido";
    else {
      vencimento = Math.floor(fat) + total;
      const limiteProducao = producao === null ? null : Math.floor(fat) + producao;
      const chegada = num(r.Q), comparacao = finalizada ? chegada : ref;
      if (Math.floor(fat) > ref) motivo = "Faturamento posterior à análise";
      else if (finalizada && (chegada === null || chegada <= 0)) motivo = "Sem chegada real";
      else if (finalizada && Math.floor(chegada!) < Math.floor(fat)) motivo = "Chegada anterior ao faturamento";
      else {
        saldo = vencimento - Math.floor(comparacao!);
        if (saldo < 0) { status = "red"; motivo = finalizada ? "Chegada após o prazo total" : "Prazo total vencido"; }
        else if (finalizada) status = "green";
        else if (producao === null || producao < 0) motivo = "Prazo de produção ausente ou inválido";
        else {
          const semNf = r.O == null || String(r.O).trim() === "", emissao = num(r.O);
          if (!semNf && (emissao === null || emissao <= 0)) motivo = "Emissão NF inválida";
          else if (!semNf && Math.floor(emissao!) < Math.floor(fat)) motivo = "Emissão anterior ao faturamento";
          else if (!semNf && Math.floor(emissao!) > limiteProducao!) { status = "amber"; motivo = `NF emitida após limite de produção (${dataBR(limiteProducao)})`; }
          else if (semNf && limiteProducao! < ref) { status = "amber"; motivo = `Sem emissão; produção venceu em ${dataBR(limiteProducao)}`; }
          else status = "green";
        }
      }
    }
    return {
      rota: r.D || "", veiculo: r.G || "",
      origem: Number(r.B), nomeOrigem: r.C || String(r.B), destino: Number(r.L), nomeDestino: r.M || String(r.L),
      elo, processo: r.H || "", faturamento: fat !== null && fat > 0 ? Math.floor(fat) : null,
      status, motivo, saldo, vencimento, finalizada,
    };
  });
}

export type Sentido = "receber" | "expedir";

/** Cargas em aberto do CD: a receber (ele é o destino) ou a expedir (ele é a origem). */
export const cargasDoCd = (cargas: Carga[], cd: number, sentido: Sentido) =>
  cargas.filter((c) => !c.finalizada && (sentido === "receber" ? c.destino === cd : c.origem === cd));

/** Dias de faturamento do menor ao maior (e "sem data" se houver carga sem faturamento). */
export function diasDeFaturamento(cs: Carga[]): (number | null)[] {
  const ds = cs.map((c) => c.faturamento).filter((d): d is number => d != null);
  const dias: (number | null)[] = [];
  if (ds.length) for (let d = Math.min(...ds); d <= Math.max(...ds); d++) dias.push(d);
  if (cs.some((c) => c.faturamento == null)) dias.push(null);
  return dias;
}

export const indiceElo = (elo: string) => ELOS.findIndex((e) => norm(e) === norm(elo));
export const nomeElo = (elo: string) => NOME_ELO[indiceElo(elo)] ?? elo;
