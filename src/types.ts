export interface Capacidade {
  id: number;
  dataMovimentacao: string; // YYYY-MM-DD
  cd: number;
  categoria: string;
  capacidadeInbound: number | null;
  capacidadeOutboundFracionado: number | null;
  capacidadeOutboundFechado: number | null;
  recebimentoRemunerado?: number | null;
  /** realizado do dia (vindo do banco bases; só dias passados) */
  realizadoInbound?: number | null;
  realizadoFracionado?: number | null;
  realizadoFechada?: number | null;
}

/** admin = ADM (vê e edita); os demais só visualizam (e fazem a sua etapa no recebimento remunerado). */
export type UserRole = "admin" | "ppcp" | "ga" | "operacoes" | "orcamento";

export const NOME_PERFIL: Record<UserRole, string> = {
  admin: "Administrador",
  ppcp: "PPCP",
  ga: "Gestão de Abastecimento",
  operacoes: "Operações",
  orcamento: "Gestão Orçamentária",
};

export interface User {
  username: string;
  name: string;
  role: UserRole;
  email?: string;
  token?: string;
}

export interface Filters {
  cd: string;
  ano: string;
  mes: string;
  categoria: string;
}

export interface DayRow {
  id: number;
  dateStr: string; // YYYY-MM-DD
  weekday: string;
  capacidadeInbound: number | null;
  capacidadeOutboundFracionado: number | null;
  capacidadeOutboundFechado: number | null;
  recebimentoRemunerado?: number | null;
  raw: Capacidade;
}

export interface WeekRow {
  weekNumber: number; // 1, 2, 3, 4, 5
  weekLabel: string; // e.g. "Semana 1 (01/06 a 07/06)"
  startDate: string;
  endDate: string;
  capacidadeInbound: number;
  capacidadeOutboundFracionado: number;
  capacidadeOutboundFechado: number;
  days: DayRow[];
}

export interface MonthRow {
  monthKey: string; // "YYYY-MM"
  monthName: string; // "Julho de 2026"
  capacidadeInbound: number;
  capacidadeOutboundFracionado: number;
  capacidadeOutboundFechado: number;
  weeks: WeekRow[];
  cd: number;
  categoria: string;
}

export interface HistoricoEstoque {
  data: string; // YYYY-MM-DD
  origem: "REAL" | string;
  qtdPosicoes: number;
  qtdOcupada: number;
  percentualOcupacao: number;
}

export interface ProjecaoEstoque {
  data: string; // YYYY-MM-DD
  origem: "PROJETADO" | string;
  qtdPosicoes: number;
  qtdOcupada: number;
  percentualOcupacao: number;
}

export interface PainelEstoqueSubCategoria {
  cd: number;
  categoria: string;
  subCategoria: string;
  historico: HistoricoEstoque[];
  projecao: ProjecaoEstoque[];
}

// ============================================
// PAINEL GERENCIAL - STATUS DIÁRIO DA OPERAÇÃO
// ============================================

export interface CategoriaAlerta {
  nome: string;
  percentual: number;
  livres?: number;
  senhas?: number;
  capacidade?: number;
  /** agendas: categoria com capacidade 0 e senhas agendadas */
  semCapacidade?: boolean;
}

export interface FornecedorBacklog {
  nome: string;
  senhasAtrasadas: number;
}

export interface RotaBacklogOutbound {
  nome: string;
  pedidos: number;
  cargas?: number;
}

export interface StatusCdGerencial {
  cd: number; // 1965, 1942, 930, 7801
  nome: string;
  regiao?: string;
  statusGeral: "NORMAL" | "ATENÇÃO" | "CRÍTICO";
  ocupacao: {
    percentual: number;
    total: number;
    ocupada: number;
    livre: number;
    bloqueada: number;
    alertaCategorias: CategoriaAlerta[];
  };
  agendas: {
    percentual: number;
    previstas: number;
    capacidade: number;
    alertaCategorias: CategoriaAlerta[];
    /** categorias acima da capacidade além das mostradas (a API manda só as 3 maiores) */
    outrasAcima?: number;
    /** a API de agendas respondeu, mas não há agenda importada para o dia deste CD */
    semDados?: boolean;
  };
  backlogRecebimento: {
    senhasAtraso: number;
    diffDiaAnterior: number;
    topFornecedores: FornecedorBacklog[];
    /** fornecedores em backlog além dos 3 mostrados (vindo do banco) */
    outrosFornecedores?: number;
    /** true = backlog vindo do banco (arquivo diário), sem edição manual */
    doBanco?: boolean;
  };
  backlogFaturamento: {
    percentual: number;
    capacidade: number;
    backlogPrevisto14h: number;
  };
  // Retrocompatibilidade se necessário
  backlogInbound?: {
    senhasAtraso: number;
    diffDiaAnterior: number;
    topFornecedores: FornecedorBacklog[];
  };
  backlogOutbound?: {
    pedidosRetidos: number;
    diffDiaAnterior: number;
    cargasRetidas: number;
    janelasExpiradas: number;
    topRotas: RotaBacklogOutbound[];
  };
}

export interface PainelGerencialData {
  dataReferencia: string;
  distribuicao: string;
  cds: StatusCdGerencial[];
}

export interface ApiResumoSubCategoria {
  categoria: string;
  subCategoria: string;
  percentualOcupacao: number;
  qtdLivre: number;
}

export interface ApiResumoItem {
  cd: number;
  dataOcupacao: string;
  status: string;
  qtdCapacidade: number;
  qtdOcupada: number;
  qtdLivre: number;
  qtdBloqueada: number;
  percentualOcupacao: number;
  subCategoriasAcimaLimite: ApiResumoSubCategoria[];
  agendas?: any;
  backlogRecebimento?: any;
  backlogFaturamento?: any;
}

// ============================================
// MANHATTAN CAPACIDADES - GRADE HORÁRIA INBOUND
// ============================================

export interface ManhattanHorarioRow {
  horario: string; // "00:00-01:00", etc.
  domingo: number;
  segunda: number;
  terca: number;
  quarta: number;
  quinta: number;
  sexta: number;
  sabado: number;
  totalHorario?: number;
}

