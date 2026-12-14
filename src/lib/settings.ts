import { supabase } from "./supabase";

export async function isRegistrationOpen(): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("value")
      .eq("key", "registration_open")
      .single();

    if (error || !data) {
      if (error && error.code === "PGRST116") {
        await setRegistrationOpen(true);
        return true;
      }
      return true;
    }

    return data.value === true || data.value === "true";
  } catch (err) {
    console.error("Erro ao buscar status do cadastro:", err);
    return true;
  }
}

export async function setRegistrationOpen(isOpen: boolean): Promise<boolean> {
  try {
    const { error } = await supabase.from("global_settings").upsert(
      {
        key: "registration_open",
        value: isOpen,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );

    if (error) {
      console.error("Erro ao salvar status do cadastro:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Erro ao salvar status do cadastro:", err);
    return false;
  }
}

export async function getAITokens(): Promise<{ geminiKey: string; groqKey: string }> {
  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("key, value")
      .in("key", ["ai_gemini_api_key", "ai_groq_api_key"]);

    if (error || !data) return { geminiKey: "", groqKey: "" };

    const geminiKey = data.find((r) => r.key === "ai_gemini_api_key")?.value || "";
    const groqKey = data.find((r) => r.key === "ai_groq_api_key")?.value || "";

    return { geminiKey, groqKey };
  } catch (err) {
    return { geminiKey: "", groqKey: "" };
  }
}

export async function setAITokens(geminiKey: string, groqKey: string): Promise<boolean> {
  try {
    if (geminiKey)
      await supabase
        .from("global_settings")
        .upsert(
          { key: "ai_gemini_api_key", value: geminiKey, updated_at: new Date().toISOString() },
          { onConflict: "key" },
        );
    if (groqKey || groqKey === "")
      await supabase
        .from("global_settings")
        .upsert(
          { key: "ai_groq_api_key", value: groqKey, updated_at: new Date().toISOString() },
          { onConflict: "key" },
        );
    return true;
  } catch (err) {
    return false;
  }
}

export type GlobalAppearanceSettings = {
  backgroundCss: string;
  opacity?: number;
  darkCardOpacity?: number;
  lightCardOpacity?: number;
};

let cachedAppearance: GlobalAppearanceSettings | null = null;
let appearanceTimestamp = 0;
const APPEARANCE_CACHE_TTL = 1000 * 60 * 5; // 5 minutos

export async function getGlobalAppearanceSettings(forceRefresh = false): Promise<GlobalAppearanceSettings> {
  if (!forceRefresh && cachedAppearance && (Date.now() - appearanceTimestamp < APPEARANCE_CACHE_TTL)) {
    return cachedAppearance;
  }

  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("value")
      .eq("key", "global_appearance")
      .single();

    if (error || !data) {
      cachedAppearance = {
        backgroundCss: `linear-gradient(rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(135deg, #d0d5ea 0%, #e6e3ee 45%, #fbe1ce 100%)`,
        opacity: 100,
        darkCardOpacity: 35,
        lightCardOpacity: 75,
      };
      appearanceTimestamp = Date.now();
      return cachedAppearance;
    }

    let parsed = data.value;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch (e) {}
    }

    cachedAppearance = {
      backgroundCss:
        parsed?.backgroundCss ||
        `linear-gradient(rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(135deg, #d0d5ea 0%, #e6e3ee 45%, #fbe1ce 100%)`,
      opacity: parsed?.opacity !== undefined ? parsed.opacity : 100,
      darkCardOpacity: parsed?.darkCardOpacity !== undefined ? parsed.darkCardOpacity : 35,
      lightCardOpacity: parsed?.lightCardOpacity !== undefined ? parsed.lightCardOpacity : 75,
    };
    appearanceTimestamp = Date.now();
    return cachedAppearance;
  } catch (err) {
    return cachedAppearance || {
      backgroundCss: `linear-gradient(rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(135deg, #d0d5ea 0%, #e6e3ee 45%, #fbe1ce 100%)`,
      opacity: 100,
      darkCardOpacity: 35,
      lightCardOpacity: 75,
    };
  }
}

export async function saveGlobalAppearanceSettings(
  settings: GlobalAppearanceSettings,
): Promise<boolean> {
  cachedAppearance = settings;
  appearanceTimestamp = Date.now();
  try {
    const { error } = await supabase.from("global_settings").upsert(
      {
        key: "global_appearance",
        value: settings,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );

    return !error;
  } catch (err) {
    console.error("Erro ao salvar aparência:", err);
    return false;
  }
}

export type WhatsappSettings = {
  url: string;
  instanceId: string;
  token: string;
  groupId: string;
  interval: number;
  adminPhone?: string;
  ddsReminders?: {
    enabled_0600: boolean;
    enabled_1600: boolean;
    specificGroupId: string;
  };
  requisitionAlerts?: {
    enabled: boolean;
    specificGroupId: string;
  };
  reminders?: {
    enabled: boolean;
    specificGroupId: string;
  };
  attendanceAlerts?: {
    enabled: boolean;
    specificGroupId: string;
  };
  appMotoristaAlerts?: {
    enabled: boolean;
    specificGroupId: string;
  };
  equipamentosMovimentacao?: {
    enabled: boolean;
    specificGroupId: string;
  };
  cintasInspection?: {
    enabled: boolean;
    specificGroupId: string;
  };
  purchaseOrders?: {
    enabled_group: boolean;
    enabled_individual: boolean;
    specificGroupId: string;
  };
  asoVencendo?: {
    enabled: boolean;
    specificGroupId: string;
    diasAntecipacao: number;
  };
  relatorioDiarioEquipamentos?: {
    enabled: boolean;
    specificGroupId: string;
    horaEnvio: string;
  };
  // Novo: Alertas de estoque mínimo
  estoqueMinimo?: {
    enabled: boolean;
    specificGroupId: string;
  };
  // Novo: Notificações de alteração de quantidade
  estoqueAlteracao?: {
    enabled: boolean;
    specificGroupId: string;
  };
  // Inspeção de Canteiro
  matrizResponsabilidade?: {
    enabled: boolean;
    enabled_dia_1?: boolean;
    enabled_quinta_feira?: boolean;
    specificGroupId: string;
  };
  campanhasSeguranca?: {
    enabled: boolean;
    specificGroupId: string;
  };
  desviosSeguranca?: {
    enabled: boolean;
    specificGroupId: string;
  };
  inspecaoCanteiro?: {
    enabled_agendamento: boolean;
    enabled_dia_inspecao_0700: boolean;
    enabled_correcao_item: boolean;
    specificGroupId: string;
  };
  analiseRisco?: {
    enabled_5_dias: boolean;
    enabled_dia_vencimento: boolean;
    specificGroupId: string;
  };
  vistoriasEquipamentos?: {
    enabled_20_dias: boolean;
    enabled_1_dia?: boolean;
    specificGroupId: string;
  };
  viradaCorDoMes?: {
    enabled: boolean;
    specificGroupId: string;
  };
  equipamentosStatusAlerts?: {
    enabled_quebrado: boolean;
    enabled_emprestado: boolean;
    enabled_mobilizado?: boolean;
    enabled_desmobilizado?: boolean;
    specificGroupId: string;
  };
  estoqueTransferencia?: {
    enabled: boolean;
    specificGroupId: string;
  };
  geradorManutencao?: {
    enabled: boolean;
    specificGroupId: string;
    alertHours: number;
  };
  messageTemplates?: {
    analiseRiscoVencendo5Dias?: string;
    vistoriaEquipamentoVencendo20Dias?: string;
    vistoriaEquipamentoVencendo1Dia?: string;
    viradaCorDoMesFerramentas?: string;
    analiseRiscoVencendoHoje?: string;
    campanhaSegurancaMes?: string;
    matrizResponsabilidadeLembrete?: string;
    matrizFechamentoMesAnterior?: string;
    matrizAcompanhamentoQuintaFeira?: string;
    desvioRegistrado?: string;
    desvioCorrigido?: string;
    inspecaoCanteiroAgendada?: string;
    inspecaoCanteiroDia?: string;
    inspecaoCanteiroCorrecao?: string;
    ddsHoje: string;
    ddsAmanha: string;
    lembreteHoje: string;
    lembreteAmanha: string;
    listaPresenca: string;
    requisicaoEpi: string;
    anomaliaRegistrada: string;
    anomaliaCorrigida: string;
    statusAlterado: string;
    cintasAvisoMensal: string;
    fimJornadaApp: string;
    inicioJornadaApp: string;
    cintasInspecionada: string;
    equipamentoEntrada: string;
    equipamentoSaida: string;
    pedidoCompraGrupo: string;
    pedidoCompraIndividual: string;
    pedidoCompraAtrasado?: string;
    asoVencendo: string;
    relatorioDiarioEquipamentos: string;
    // Novos templates de estoque
    estoqueMinimo: string;
    estoqueAlteracao: string;
    equipamentoQuebrado?: string;
    equipamentoEmprestado?: string;
    equipamentoMobilizado?: string;
    equipamentoDesmobilizado?: string;
    estoqueTransferencia?: string;
    geradorHorimetroManutencao?: string;
  };
};

export const WHATSAPP_DEFAULT_GROUPS = {
  ESTOQUE: "120363406691114696@g.us",
  LIDERANCA: "120363374999567363@g.us",
  AVISOS: "120363408136247156@g.us",
  DESVIOS: "120363409913606942@g.us",
  MOTORISTAS: "120363402703768386@g.us",
} as const;

const defaultWhatsappSettings: WhatsappSettings = {
  url: "",
  instanceId: "",
  token: "",
  groupId: WHATSAPP_DEFAULT_GROUPS.LIDERANCA,
  interval: 30,
  adminPhone: "",
  ddsReminders: {
    enabled_0600: false,
    enabled_1600: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  requisitionAlerts: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.ESTOQUE,
  },
  reminders: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  attendanceAlerts: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  appMotoristaAlerts: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.MOTORISTAS,
  },
  equipamentosMovimentacao: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.MOTORISTAS,
  },
  cintasInspection: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  purchaseOrders: {
    enabled_group: false,
    enabled_individual: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.ESTOQUE,
  },
  asoVencendo: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.LIDERANCA,
    diasAntecipacao: 20,
  },
  relatorioDiarioEquipamentos: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.MOTORISTAS,
    horaEnvio: "08:00",
  },
  // Alertas de estoque mínimo
  estoqueMinimo: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.ESTOQUE,
  },
  // Notificações de alteração de quantidade
  estoqueAlteracao: {
    enabled: false,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.ESTOQUE,
  },
  // Transferência de estoque entre ambientes
  estoqueTransferencia: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.ESTOQUE,
  },
  // Matriz de Responsabilidades
  matrizResponsabilidade: {
    enabled: true,
    enabled_dia_1: true,
    enabled_quinta_feira: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.LIDERANCA,
  },
  campanhasSeguranca: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  desviosSeguranca: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.DESVIOS,
  },
  inspecaoCanteiro: {
    enabled_agendamento: true,
    enabled_dia_inspecao_0700: true,
    enabled_correcao_item: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  analiseRisco: {
    enabled_5_dias: true,
    enabled_dia_vencimento: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.LIDERANCA,
  },
  vistoriasEquipamentos: {
    enabled_20_dias: true,
    enabled_1_dia: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  viradaCorDoMes: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  equipamentosStatusAlerts: {
    enabled_quebrado: true,
    enabled_emprestado: true,
    enabled_mobilizado: true,
    enabled_desmobilizado: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
  },
  geradorManutencao: {
    enabled: true,
    specificGroupId: WHATSAPP_DEFAULT_GROUPS.AVISOS,
    alertHours: 20,
  },
  messageTemplates: {
    vistoriaEquipamentoVencendo20Dias:
      "⏳ *AVISO: VISTORIA DE EQUIPAMENTO VENCENDO EM {dias_restantes} DIAS* ⏳\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {placa_tag}\n📋 *Tipo de Vistoria / Laudo:* {tipo_vistoria}\n📅 *Data de Vencimento:* {data_vencimento}\n⏳ *Prazo Restante:* Faltam {dias_restantes} dia(s) para o vencimento!\n\n⚠️ _Por favor, providencie a renovação do laudo/manutenção com antecedência para evitar paralisação do equipamento na obra._\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    vistoriaEquipamentoVencendo1Dia:
      "🚨 *URGENTE: VISTORIA DE EQUIPAMENTO VENCE AMANHÃ (1 DIA)* 🚨\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {placa_tag}\n📋 *Tipo de Vistoria / Laudo:* {tipo_vistoria}\n📅 *Data de Vencimento:* {data_vencimento} (AMANHÃ!)\n⏳ *Prazo Restante:* Resta apenas {dias_restantes} dia!\n\n⚠️ _Atenção: O equipamento ficará impedido de operar na obra se a vistoria/laudo expirar sem renovação!_\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    viradaCorDoMesFerramentas:
      "🎨 *ATENÇÃO: VIRADA DA COR DO MÊS - INSPEÇÃO DE FERRAMENTAS ({mes_nome}/{ano})* 🎨\n\n📢 *Atenção Colaboradores, Encarregados e Equipe Operacional!*\nIniciamos um novo mês de trabalho. Conforme o padrão de segurança e controle de qualidade da obra, é obrigatória a atualização das cores das ferramentas:\n\n🟡 *NOVA COR DO MÊS ATUAL (VÁLIDA):* *{cor_atual}*\n🚫 *COR DO MÊS ANTERIOR (PROIBIDA):* *{cor_anterior_proibida}*\n\n🔧 *INSTRUÇÕES OBRIGATÓRIAS:*\n1. *Troca de Etiquetas:* Todas as ferramentas manuais, elétricas, pneumáticas e cintas devem receber a etiqueta/fita com a nova cor (*{cor_atual}*).\n2. *Atenção aos Checklists:* Antes de iniciar qualquer atividade, realize a inspeção minuciosa e preencha o checklist diário do equipamento/ferramenta.\n3. *Bloqueio de Uso:* Qualquer ferramenta com a cor anterior (*{cor_anterior_proibida}*) ou sem a identificação do mês está *PROIBIDA* de ser utilizada na obra até ser inspecionada!\n\n⚠️ _Mais segurança, mais resultados!_\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    analiseRiscoVencendo5Dias:
      "⏳ *AVISO: ANÁLISE DE RISCO VENCENDO EM 5 DIAS* ⏳\n\n📋 *Título:* {titulo}\n📍 *Atividade / Local:* {local}\n📅 *Válida até:* {data_validade}\n⏳ *Prazo:* Faltam 5 dias para o vencimento!\n\n⚠️ _Por favor, providencie a elaboração da nova Análise de Risco com antecedência._\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    analiseRiscoVencendoHoje:
      "🚨 *ATENÇÃO: ANÁLISE DE RISCO VENCE HOJE* 🚨\n\n📋 *Título:* {titulo}\n📍 *Atividade / Local:* {local}\n📅 *Data de Vencimento:* {data_validade} (HOJE)\n\n⚠️ _A validade desta Análise de Risco expira hoje. O Técnico de Segurança deve emitir a nova análise e fechar a anterior._\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    ddsHoje:
      "🎤 *Lembrete DDS - Hoje*\n\n👤 *Palestrante:* {palestrante}\n📅 *Data:* {data} (hoje)\n📋 {tema}\n\n_Mensagem automática - Sucena_",
    ddsAmanha:
      "🎤 *Aviso Prévio DDS - Amanhã*\n\n👤 *Palestrante:* {palestrante}\n📅 *Data:* {data} (amanhã)\n📋 {tema}\n\n_Mensagem automática - Sucena_",
    lembreteHoje:
      "🔔 *Lembrete Automático*\n\n📌 *{titulo}*\n_{descricao}_\n\n📅 Data: {data}\n⏰ Horário: {hora}\n👥 Responsáveis: {responsaveis}",
    lembreteAmanha:
      "⏳ *Aviso Antecipado de Lembrete*\n\n📌 *{titulo}*\n_{descricao}_\n\n📅 Data: {data}\n⏰ Horário: {hora}\n👥 Responsáveis: {responsaveis}",
    listaPresenca:
      "📅 Data: {data}\n\n✳️  {area}  ✳️\n\n{lista_nomes}\n───────────────────────────\n{resumo}",
    requisicaoEpi:
      "🦺 *TROCA DE EPI*\n\n📅 *Data:* {data}\n👤 *Funcionário:* {nome}\n💼 *Função:* {cargo}\n🆔 *Matrícula:* {matricula}\n📝 *Motivo:* {motivo}\n✅ *Autorizado por:* {autorizador} ({matricula_autorizador})\n\n*Itens:*\n{itens}{observacao_estoque}",
    anomaliaRegistrada:
      "🚨 *NOVA ANOMALIA REPORTADA* 🚨\n\n⏰ *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag:* {tag}\n🚙 *Placa:* {placa}\n\n⚠️ *Anomalia:* {anomalia}\n📝 *Descrição:* {descricao}\n👤 *Motorista:* {motorista}",
    anomaliaCorrigida:
      "🟢 *ANOMALIA CORRIGIDA* 🟢\n\n🕒 *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag:* {tag}\n🪧 *Placa:* {placa}\n\n✅ *Resolvido:* {anomalia}\n👤 *Motorista:* {motorista}",
    statusAlterado:
      "🔄 *MUDANÇA DE STATUS* 🔄\n\n🕒 *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag:* {tag}\n🪧 *Placa:* {placa}\n\n📌 *Novo Status:* {status}\n👤 *Motorista:* {motorista}",
    cintasAvisoMensal:
      "⚠️ *AVISO DE INSPEÇÃO MENSAL DE CINTAS*\n\n📅 *Mês:* {mes}\n🎨 *Cor do mês:* {cor}\n\n🔍 As seguintes cintas precisam ser inspecionadas:\n{lista_cintas}\n\n_Por favor, realize a inspeção e registre no sistema._\n\n_Mensagem automática - Sucena_",
    fimJornadaApp:
      "🏁 *JORNADA FINALIZADA - APP MOTORISTA*\n\n🚜 *Equipamento:* {equipamento}\n👤 *Operador/Motorista:* {motorista}\n👷‍♂️ *Ajudante:* {ajudante}\n📅 *Data:* {data}\n🛣️ *KM Final:* {km}\n⏱️ *Horímetro Final:* {horimetro}\n\n_Mensagem Automática - G. Sucena_",
    cintasInspecionada:
      "✅ *INSPEÇÃO DE CINTA REGISTRADA*\n\n🔗 *Tag:* {tag}\n📋 *Descrição:* {descricao}\n🎨 *Cor:* {cor}\n📅 *Data:* {data}\n👤 *Responsável:* {responsavel}\n\n_Mensagem automática - Sucena_",
    equipamentoEntrada:
      "🚜 *ENTRADA DE EQUIPAMENTO*\n\n⏰ *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🚙 *Placa:* {placa}\n\n_Mensagem automática - Sucena_",
    equipamentoSaida:
      "🚜 *SAÍDA DE EQUIPAMENTO*\n\n⏰ *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🚙 *Placa:* {placa}\n\n⚠️ *Motivo:* {motivo}\n\n_Mensagem automática - Sucena_",
    pedidoCompraGrupo:
      "📦 *NOVO PEDIDO DE COMPRA #{numero_pedido}*\n\n👤 *Requisitante:* {requisitante}\n👥 *Responsável(is):* {responsaveis}\n📅 *Data Esperada:* {data_esperada}\n🚨 *Prioridade:* {prioridade}\n📝 *Observações:* {observacoes}\n\n*Itens do Pedido:*\n{itens}\n\n_Mensagem automática - Sucena_",
    pedidoCompraIndividual:
      "📦 *NOVO PEDIDO DE COMPRA #{numero_pedido} ATRIBUÍDO A VOCÊ*\n\n👤 *Requisitante:* {requisitante}\n📅 *Data Esperada:* {data_esperada}\n🚨 *Prioridade:* {prioridade}\n📝 *Observações:* {observacoes}\n\n*Itens do Pedido:*\n{itens}\n\n_Acesse o sistema para mais detalhes._",
    pedidoCompraAtrasado:
      "🚨 *ALERTA: PEDIDO DE COMPRA EM ATRASO #{numero_pedido}* 🚨\n\n⚠️ *Atenção:* Este pedido ultrapassou a data prevista de entrega e encontra-se pendente!\n\n📋 *Pedido:* #{numero_pedido}\n📊 *Status Atual:* {status}\n🚨 *Prioridade:* {prioridade}\n📅 *Data Prevista:* {data_esperada}\n⏳ *Dias em Atraso:* {dias_atraso} dia(s)\n👤 *Requisitante:* {requisitante}\n👥 *Responsável(is):* {responsaveis}\n📝 *Observações:* {observacoes}\n\n🛒 *Itens Solicitados:*\n{itens}\n\n⚠️ _Favor verificar com urgência o andamento deste pedido junto aos fornecedores/compras._\n_Mensagem automática - Sucena_",
    inicioJornadaApp:
      "🚀 *INÍCIO DE JORNADA* 🚀\n\n🕒 *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag:* {tag}\n🪧 *Placa:* {placa}\n\n👤 *Motorista:* {motorista}\n👷‍♂️ *Ajudante:* {ajudante}",
    asoVencendo:
      "⚠️ *AVISO: ASO VENCENDO* ⚠️\n\n📅 *Data do aviso:* {data_aviso}\n⏰ *Vencimento em:* {dias_vencendo} dia(s)\n\n👤 *Funcionário:* {nome}\n💼 *Função:* {cargo}\n🆔 *Matrícula:* {matricula}\n📋 *Tipo de ASO:* {tipo_aso}\n📆 *Data de validade:* {data_validade}\n\n_Por favor, providencie a renovação do ASO com antecedência._\n\n_Mensagem automática - Sucena_",
    relatorioDiarioEquipamentos:
      "📊 *RELATÓRIO DIÁRIO DE EQUIPAMENTOS*\n\n📅 *Data:* {data}\n🕐 *Hora:* {hora}\n\n✅ *Em operação:* {quantidade_operando}\n🔧 *Em manutenção:* {quantidade_manutencao}\n\n{lista_manutencao}\n\n_Mensagem automática - Sucena_",
    // Templates de estoque
    estoqueMinimo:
      "⚠️ *ALERTA: ESTOQUE MÍNIMO* ⚠️\n\n📦 *Produto:* {produto}\n🏷️ *Código:* {codigo}\n📍 *Localização:* {localizacao}\n\n🔴 *Quantidade atual:* {quantidade_atual} {unidade}\n📉 *Estoque mínimo:* {estoque_minimo} {unidade}\n\n_Reponha o estoque o mais rápido possível._\n\n_Mensagem automática - Sucena_",
    estoqueAlteracao:
      "📝 *ALTERAÇÃO DE ESTOQUE*\n\n👤 *Responsável:* {responsavel}\n📦 *Produto:* {produto}\n🏷️ *Código:* {codigo}\n\n🔄 *Quantidade anterior:* {quantidade_anterior} {unidade}\n➡️ *Nova quantidade:* {nova_quantidade} {unidade}\n📝 *Diferença:* {diferenca} {unidade}\n\n_Mensagem automática - Sucena_",
            matrizResponsabilidadeLembrete:
      "📋 *LEMBRETE: MATRIZ DE RESPONSABILIDADES ({mes_nome}/{ano})* 📋\n\n⏳ *Faltam {dias_restantes} dia(s) para finalizar o mês!*\nPor favor, verifiquem o preenchimento das atividades do seu cargo na Matriz de Segurança.\n\n📊 *SITUAÇÃO ATUAL:*\n• Cargos Concluídos (100%): *{cargos_concluidos}/{total_cargos}*\n• Cargos Pendentes: *{cargos_pendentes}*\n\n✅ *JÁ PREENCHERAM / CONCLUÍDOS:*\n{lista_concluidos}\n\n⏳ *FALTA PREENCHER / PENDENTES:*\n{lista_pendentes}\n\n🔗 _Acesse o sistema e atualize as atividades da sua função antes do fechamento do mês!_\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    matrizFechamentoMesAnterior:
      "🏁 *FECHAMENTO DA MATRIZ DE RESPONSABILIDADES ({mes_anterior_nome}/{ano})* 🏁\n\nEncerramos o mês de *{mes_anterior_nome}* e realizamos o fechamento oficial do cumprimento das metas da Matriz de Responsabilidades em Segurança do Trabalho.\n\n📊 *BALANÇO FINAL:*\n• Cargos Concluídos (100%): *{cargos_concluidos}/{total_cargos}*\n• Cargos Pendentes: *{cargos_pendentes}*\n\n🏆 *PARABÉNS AOS CONCLUINTES (100% CUMPRIDO):*\n{lista_concluidos}\n\n👏 _Parabenizamos todos os líderes e colaboradores que atingiram 100% das suas metas no mês de {mes_anterior_nome}, demonstrando responsabilidade, disciplina e compromisso exemplar com a segurança de todos!_\n\n⚠️ *CARGOS COM PENDÊNCIAS:*\n{lista_pendentes}\n\n📢 *ORIENTAÇÃO PARA O MÊS DE {mes_atual_nome}:*\n_Atenção redobrada aos que não concluíram suas atividades no mês anterior. Iniciamos agora um novo mês ({mes_atual_nome})! Contamos com mais dedicação, proatividade e acompanhamento diário das inspeções e evidências para que alcancemos 100% de conformidade neste novo ciclo!_\n\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    matrizAcompanhamentoQuintaFeira:
      "📅 *ACOMPANHAMENTO SEMANAL: MATRIZ DE RESPONSABILIDADES ({mes_nome}/{ano})* 📅\n\nOlá, equipe! Hoje é quinta-feira ({data}), dia de acompanhamento semanal do preenchimento das atividades da Matriz de Segurança do Trabalho.\n\n📊 *SITUAÇÃO ATUAL DA MATRIZ:*\n• Cargos Concluídos (100%): *{cargos_concluidos}/{total_cargos}*\n• Cargos Pendentes: *{cargos_pendentes}*\n\n✅ *JÁ CONCLUÍDOS (100%):*\n{lista_concluidos}\n\n⏳ *PENDENTES / EM ANDAMENTO:*\n{lista_pendentes}\n\n💡 *LEMBRETE:*\n_Aproveitem os próximos dias para atualizar suas inspeções, registrar as evidências e não acumular atividades para a última hora._\n\n_Mensagem automática - Sucena / Hydro Reabilitação_",
    campanhaSegurancaMes:
      "🎗️ *CAMPANHA DO MÊS: {campanha_nome} ({mes_nome})* 🎗️\n\n💡 *Conscientização:* {tema}\n\n📝 *Sobre a campanha:*\n{descricao}\n\n📢 *Mensagem:* \"{frase}\"\n\n_Mensagem automática de Segurança do Trabalho - Sucena / Hydro Reabilitação_",
    desvioRegistrado:
      "⚠️ *NOVO DESVIO DE SEGURANÇA REGISTRADO* ⚠️\n\n📌 *Título:* {titulo}\n📝 *Descrição:* {descricao}\n🚨 *Prioridade:* {prioridade}\n⚠️ *Risco:* {risco} ({gravidade})\n📂 *Categoria:* {categoria}\n📍 *Local:* {local} {area}\n\n👷 *Técnico Responsável:* {tecnico}\n👥 *Pessoas Responsáveis:* {responsaveis}\n🏢 *Empresa/Equipe:* {empresa}\n⏰ *Data Limite para Correção:* {previsao}\n\n💡 *Instrução / Sugestão:* {sugestao}\n\n_Mensagem automática - Sucena Segurança_",
    desvioCorrigido:
      "✅ *DESVIO DE SEGURANÇA CORRIGIDO* ✅\n\n📌 *Título do Desvio:* {titulo}\n📂 *Categoria:* {categoria}\n📍 *Local:* {local} {area}\n⚠️ *Risco Original:* {risco} ({gravidade})\n\n🛠️ *CORREÇÃO REALIZADA — O QUE FOI FEITO:*\n{correcao}\n\n👤 *Corrigido por:* {usuario}\n📅 *Data da Correção:* {data_correcao}\n👷 *Técnico Responsável:* {tecnico}\n👥 *Pessoas Responsáveis:* {responsaveis}\n🏢 *Empresa/Equipe:* {empresa}\n\n_Mensagem automática - Sucena Segurança_",
    inspecaoCanteiroAgendada:
      "🏗️ *NOVA INSPEÇÃO DE CANTEIRO AGENDADA* 🏗️\n\n📅 *Data da Inspeção:* {data_inspecao}\n📍 *Local / Frente:* {local}\n👤 *Responsável:* {responsavel}\n🕒 *Turno:* {turno}\n🏗️ *Área:* {area}\n⏳ *Prazo Final:* {prazo}\n\n⚠️ *Pontos de Atenção ({total_pontos}):*\n{lista_itens}\n\n_Mensagem automática - Sucena Segurança_",
    inspecaoCanteiroDia:
      "🚨 *HOJE É DIA DE INSPEÇÃO DE CANTEIRO (07:00)* 🚨\n\n📅 *Data:* {data_inspecao} (Hoje)\n📍 *Local:* {local}\n👤 *Responsável:* {responsavel}\n🕒 *Turno:* {turno}\n🏗️ *Área:* {area}\n\n📊 *Situação Atual:*\n• Total de pontos: {total_pontos}\n• ✅ Corrigidos: {total_corrigidos}\n• ⏳ Pendentes: {total_pendentes}\n\n{lista_pendencias}\n\n_Favor verificar os pontos pendentes antes da fiscalização.\n_Mensagem automática - Sucena Segurança_",
    inspecaoCanteiroCorrecao:
      "✅ *ITEM DE INSPEÇÃO DE CANTEIRO CORRIGIDO*\n\n🏗️ *Ponto:* {titulo_item}\n📂 *Categoria:* {categoria}\n🚨 *Prioridade:* {prioridade}\n📍 *Local:* {local}\n📅 *Prazo:* {prazo}\n\n🛠️ *O que foi feito na correção:*\n{o_que_foi_feito}\n\n👤 *Atualizado por:* {usuario}\n🕒 *Concluído em:* {data_correcao}\n📊 *Progresso da Inspeção:* {total_corrigidos}/{total_pontos} itens corrigidos ({porcentagem}%)\n\n_Mensagem automática - Sucena Segurança_",
    equipamentoQuebrado:
      "🚨 *ALERTA: EQUIPAMENTO MARCADO COMO QUEBRADO* 🚨\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag / Identificação:* {tag}\n📂 *Categoria:* {categoria}\n⚠️ *Motivo do Defeito:* {motivo}\n📅 *Data e Hora:* {data_hora}\n👤 *Registrado por:* {responsavel}\n📝 *Observações:* {observacoes}\n\n⚠️ _Equipamento paralisado. Não contará no RDO principal até ser regularizado._\n_Mensagem automática - Sucena / Gestão Operacional_",
    equipamentoEmprestado:
      "🤝 *AVISO: EQUIPAMENTO EMPRESTADO* 🤝\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Tag / Identificação:* {tag}\n📂 *Categoria:* {categoria}\n🏢 *Empresa Destino:* {empresa}\n📅 *Data e Hora do Empréstimo:* {data_hora}\n👤 *Registrado por:* {responsavel}\n📝 *Observações:* {observacoes}\n\nℹ️ _Equipamento cedido temporariamente à empresa informada._\n_Mensagem automática - Sucena / Gestão Operacional_",
    equipamentoMobilizado:
      "🚜 *NOVO EQUIPAMENTO MOBILIZADO NA OBRA* 🚜\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {tag}\n📂 *Categoria:* {categoria}\n⚙️ *Tipo / Modelo:* {tipo}\n📅 *Data de Mobilização:* {data_mobilizacao}\n⏰ *Data e Hora do Registro:* {data_hora}\n👤 *Cadastrado por:* {responsavel}\n📝 *Observações:* {observacoes}\n\n✅ _Equipamento mobilizado com sucesso e liberado para exibição operacional e no RDO._\n_Mensagem automática - Sucena / Gestão de Equipamentos_",
    equipamentoDesmobilizado:
      "🚚 *AVISO: EQUIPAMENTO DESMOBILIZADO DA OBRA* 🚚\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {tag}\n📂 *Categoria:* {categoria}\n⚙️ *Tipo / Modelo:* {tipo}\n📅 *Data da Desmobilização:* {data_desmobilizacao}\n⏰ *Data e Hora do Registro:* {data_hora}\n👤 *Registrado por:* {responsavel}\n⚠️ *Motivo:* {motivo}\n📝 *Observações:* {observacoes}\n\nℹ️ _Equipamento desmobilizado da obra. Não constará mais na lista ativa de operação nem no RDO em datas futuras._\n_Mensagem automática - Sucena / Gestão de Equipamentos_",
    estoqueTransferencia:
      "🔄 *TRANSFERÊNCIA DE ESTOQUE ENTRE AMBIENTES* 🔄\n\n📦 *Produto:* {produto}\n🏷️ *Código:* {codigo}\n📂 *Categoria:* {categoria}\n🔢 *Quantidade Transferida:* {quantidade} {unidade}\n\n📤 *Origem:* {ambiente_origem}\n📥 *Destino:* {ambiente_destino}\n\n📊 *Saldos Atualizados:*\n• Saldo restante na Origem: {saldo_origem} {unidade}\n• Novo saldo no Destino: {saldo_destino} {unidade}\n\n📅 *Data e Hora:* {data_hora}\n👤 *Responsável:* {responsavel}\n📝 *Observações:* {observacoes}\n\n_Mensagem automática - Sucena Almoxarifado / Estoque_",
    geradorHorimetroManutencao:
      "⚡ *ALERTA: MANUTENÇÃO PREVENTIVA DO GERADOR* ⚡\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *TAG / Placa:* {tag}\n⏱️ *Horímetro Atual:* {horimetro_atual} h\n🔧 *Próxima Manutenção:* {proximo_horimetro} h\n⏳ *Horas Restantes:* {horas_restantes} h\n📅 *Data / Hora:* {data_hora}\n👤 *Atualizado por:* {responsavel}\n\n⚠️ *Atenção:* Restam apenas {horas_restantes} horas para o horímetro de manutenção do gerador! Programar a manutenção preventiva com antecedência para evitar paradas operacionais.\n\n_Mensagem automática - Sucena / Gestão de Equipamentos_",
  },
};

const WHATSAPP_SETTINGS_CACHE_KEY = "sucena_whatsapp_settings_cache";

export function extractWhatsappGroups(settings: WhatsappSettings): Record<string, string> {
  return {
    groupId: settings.groupId || "",
    ddsReminders: settings.ddsReminders?.specificGroupId || "",
    requisitionAlerts: settings.requisitionAlerts?.specificGroupId || "",
    purchaseOrders: settings.purchaseOrders?.specificGroupId || "",
    asoVencendo: settings.asoVencendo?.specificGroupId || "",
    relatorioDiarioEquipamentos: settings.relatorioDiarioEquipamentos?.specificGroupId || "",
    estoqueMinimo: settings.estoqueMinimo?.specificGroupId || "",
    estoqueAlteracao: settings.estoqueAlteracao?.specificGroupId || "",
    estoqueTransferencia: settings.estoqueTransferencia?.specificGroupId || "",
    inspecaoCanteiro: settings.inspecaoCanteiro?.specificGroupId || "",
    desviosSeguranca: settings.desviosSeguranca?.specificGroupId || "",
    campanhasSeguranca: settings.campanhasSeguranca?.specificGroupId || "",
    matrizResponsabilidade: settings.matrizResponsabilidade?.specificGroupId || "",
    analiseRisco: settings.analiseRisco?.specificGroupId || "",
    vistoriasEquipamentos: settings.vistoriasEquipamentos?.specificGroupId || "",
    viradaCorDoMes: settings.viradaCorDoMes?.specificGroupId || "",
    equipamentosStatusAlerts: settings.equipamentosStatusAlerts?.specificGroupId || "",
    geradorManutencao: settings.geradorManutencao?.specificGroupId || "",
    appMotoristaAlerts: settings.appMotoristaAlerts?.specificGroupId || "",
    equipamentosMovimentacao: settings.equipamentosMovimentacao?.specificGroupId || "",
    cintasInspection: settings.cintasInspection?.specificGroupId || "",
    reminders: settings.reminders?.specificGroupId || "",
    attendanceAlerts: settings.attendanceAlerts?.specificGroupId || "",
  };
}

export function applyWhatsappGroups(baseSettings: WhatsappSettings, groups: Record<string, string>): WhatsappSettings {
  return {
    ...baseSettings,
    groupId: groups.groupId ?? "",
    ddsReminders: {
      ...baseSettings.ddsReminders!,
      specificGroupId: groups.ddsReminders ?? "",
    },
    requisitionAlerts: {
      ...baseSettings.requisitionAlerts!,
      specificGroupId: groups.requisitionAlerts ?? "",
    },
    purchaseOrders: {
      ...baseSettings.purchaseOrders!,
      specificGroupId: groups.purchaseOrders ?? "",
    },
    asoVencendo: {
      ...baseSettings.asoVencendo!,
      specificGroupId: groups.asoVencendo ?? "",
    },
    relatorioDiarioEquipamentos: {
      ...baseSettings.relatorioDiarioEquipamentos!,
      specificGroupId: groups.relatorioDiarioEquipamentos ?? "",
    },
    estoqueMinimo: {
      ...baseSettings.estoqueMinimo!,
      specificGroupId: groups.estoqueMinimo ?? "",
    },
    estoqueAlteracao: {
      ...baseSettings.estoqueAlteracao!,
      specificGroupId: groups.estoqueAlteracao ?? "",
    },
    estoqueTransferencia: {
      ...baseSettings.estoqueTransferencia!,
      specificGroupId: groups.estoqueTransferencia ?? "",
    },
    inspecaoCanteiro: {
      ...baseSettings.inspecaoCanteiro!,
      specificGroupId: groups.inspecaoCanteiro ?? "",
    },
    desviosSeguranca: {
      ...baseSettings.desviosSeguranca!,
      specificGroupId: groups.desviosSeguranca ?? "",
    },
    campanhasSeguranca: {
      ...baseSettings.campanhasSeguranca!,
      specificGroupId: groups.campanhasSeguranca ?? "",
    },
    matrizResponsabilidade: {
      ...baseSettings.matrizResponsabilidade!,
      specificGroupId: groups.matrizResponsabilidade ?? "",
    },
    analiseRisco: {
      ...baseSettings.analiseRisco!,
      specificGroupId: groups.analiseRisco ?? "",
    },
    vistoriasEquipamentos: {
      ...baseSettings.vistoriasEquipamentos!,
      specificGroupId: groups.vistoriasEquipamentos ?? "",
    },
    viradaCorDoMes: {
      ...baseSettings.viradaCorDoMes!,
      specificGroupId: groups.viradaCorDoMes ?? "",
    },
    equipamentosStatusAlerts: {
      ...baseSettings.equipamentosStatusAlerts!,
      specificGroupId: groups.equipamentosStatusAlerts ?? "",
    },
    geradorManutencao: {
      ...baseSettings.geradorManutencao!,
      specificGroupId: groups.geradorManutencao ?? "",
    },
    appMotoristaAlerts: {
      ...baseSettings.appMotoristaAlerts!,
      specificGroupId: groups.appMotoristaAlerts ?? "",
    },
    equipamentosMovimentacao: {
      ...baseSettings.equipamentosMovimentacao!,
      specificGroupId: groups.equipamentosMovimentacao ?? "",
    },
    cintasInspection: {
      ...baseSettings.cintasInspection!,
      specificGroupId: groups.cintasInspection ?? "",
    },
    reminders: {
      ...baseSettings.reminders!,
      specificGroupId: groups.reminders ?? "",
    },
    attendanceAlerts: {
      ...baseSettings.attendanceAlerts!,
      specificGroupId: groups.attendanceAlerts ?? "",
    },
  };
}

export function sanitizeJsonObject<T>(val: any, fallback: T): T {
  if (!val) return fallback;
  let parsed = val;
  while (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      break;
    }
  }
  // Reconstruct if serialized into character index keys like {"0": "{", "1": "\""}
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "0" in parsed && "1" in parsed) {
    try {
      const reconstructed = Object.keys(parsed)
        .filter((k) => /^\d+$/.test(k))
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => (parsed as any)[k])
        .join("");
      parsed = JSON.parse(reconstructed);
    } catch (e) {
      console.warn("Failed to reconstruct object from numeric keys:", e);
    }
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const cleaned: any = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!/^\d+$/.test(k)) {
        cleaned[k] = v;
      }
    }
    return cleaned as T;
  }
  return fallback;
}

// Cache em memória (30 s) + dedupe: os alert managers chamam
// getWhatsappSettings() a cada minuto e vários componentes ao mesmo tempo no
// mount do dashboard. Sem isso cada chamada é um round-trip ao Supabase.
const whatsappSettingsCache = new Map<string, { at: number; value: WhatsappSettings }>()
const whatsappSettingsInflight = new Map<string, Promise<WhatsappSettings>>()

export async function getWhatsappSettings(env?: string): Promise<WhatsappSettings> {
  const targetEnv =
    env ||
    (typeof window !== "undefined" ? localStorage.getItem("sucena_environment") || "barcarena" : "barcarena")

  const hit = whatsappSettingsCache.get(targetEnv)
  if (hit && Date.now() - hit.at < 30_000) {
    return JSON.parse(JSON.stringify(hit.value))
  }

  const pending = whatsappSettingsInflight.get(targetEnv)
  if (pending) return pending.then((v) => JSON.parse(JSON.stringify(v)))

  const job = loadWhatsappSettings(targetEnv)
  whatsappSettingsInflight.set(targetEnv, job)
  try {
    const loaded = await job
    whatsappSettingsCache.set(targetEnv, { at: Date.now(), value: loaded })
    return JSON.parse(JSON.stringify(loaded))
  } finally {
    whatsappSettingsInflight.delete(targetEnv)
  }
}

async function loadWhatsappSettings(env?: string): Promise<WhatsappSettings> {
  const targetEnv = env || (typeof window !== "undefined" ? localStorage.getItem("sucena_environment") || "barcarena" : "barcarena");

  let baseSettings = defaultWhatsappSettings;

  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("value")
      .eq("key", "whatsapp_settings")
      .single();

    if (!error && data && data.value) {
      const loaded = sanitizeJsonObject(data.value, defaultWhatsappSettings);
      const loadedTemplates = loaded.messageTemplates || {};
      const mergedTemplates: any = { ...defaultWhatsappSettings.messageTemplates! };
      for (const key of Object.keys(
        defaultWhatsappSettings.messageTemplates!,
      ) as (keyof NonNullable<typeof defaultWhatsappSettings.messageTemplates>)[]) {
        if (
          loadedTemplates[key] &&
          typeof loadedTemplates[key] === "string" &&
          loadedTemplates[key].trim().length > 0
        ) {
          mergedTemplates[key] = loadedTemplates[key];
        }
      }

      baseSettings = {
        ...defaultWhatsappSettings,
        ...loaded,
        messageTemplates: mergedTemplates,
      };

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(WHATSAPP_SETTINGS_CACHE_KEY, JSON.stringify(baseSettings));
        } catch (_) {}
      }
    }
  } catch (err) {
    console.warn("Erro ao buscar configs do whatsapp no Supabase, tentando cache local:", err);
  }

  // Fallback para cache local no localStorage
  if (baseSettings === defaultWhatsappSettings && typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(WHATSAPP_SETTINGS_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        baseSettings = {
          ...defaultWhatsappSettings,
          ...parsed,
          messageTemplates: {
            ...defaultWhatsappSettings.messageTemplates,
            ...(parsed.messageTemplates || {}),
          },
        };
      }
    } catch (_) {}
  }

  // Se o ambiente for hydro-civil:
  // Usa o mesmo API (url, instanceId, token, etc.), mas aplica os grupos do Civil!
  if (targetEnv === "hydro-civil") {
    let civilGroups: Record<string, string> | null = null;

    try {
      const { data: civilData } = await supabase
        .from("global_settings")
        .select("value")
        .eq("key", "whatsapp_groups_hydro-civil")
        .maybeSingle();

      if (civilData?.value && typeof civilData.value === "object") {
        civilGroups = civilData.value as Record<string, string>;
      }
    } catch (_) {}

    if (!civilGroups && typeof window !== "undefined") {
      try {
        const cachedCivil = localStorage.getItem("sucena_whatsapp_groups_hydro-civil");
        if (cachedCivil) civilGroups = JSON.parse(cachedCivil);
      } catch (_) {}
    }

    const finalCivilGroups = civilGroups || {
      groupId: "",
      ddsReminders: "",
      requisitionAlerts: "",
      purchaseOrders: "",
      asoVencendo: "",
      relatorioDiarioEquipamentos: "",
      estoqueMinimo: "",
      estoqueAlteracao: "",
      estoqueTransferencia: "",
      inspecaoCanteiro: "",
      desviosSeguranca: "",
      campanhasSeguranca: "",
      matrizResponsabilidade: "",
      analiseRisco: "",
      vistoriasEquipamentos: "",
      viradaCorDoMes: "",
      equipamentosStatusAlerts: "",
      appMotoristaAlerts: "",
      equipamentosMovimentacao: "",
      cintasInspection: "",
      reminders: "",
      attendanceAlerts: "",
    };

    return applyWhatsappGroups(baseSettings, finalCivilGroups);
  }

  return baseSettings;
}

export async function saveWhatsappSettings(
  settings: WhatsappSettings,
  env?: string,
): Promise<{ success: boolean; error?: string }> {
  whatsappSettingsCache.clear()
  whatsappSettingsInflight.clear()
  const targetEnv = env || (typeof window !== "undefined" ? localStorage.getItem("sucena_environment") || "barcarena" : "barcarena");

  try {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(WHATSAPP_SETTINGS_CACHE_KEY, JSON.stringify(settings));
      } catch (_) {}
    }

    let settingsToSaveToGlobal: any = sanitizeJsonObject(settings, defaultWhatsappSettings);

    if (targetEnv === "hydro-civil") {
      // Salva os grupos específicos do Civil em 'whatsapp_groups_hydro-civil'
      const civilGroups = extractWhatsappGroups(settings);
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("sucena_whatsapp_groups_hydro-civil", JSON.stringify(civilGroups));
        } catch (_) {}
      }

      await supabase.from("global_settings").upsert(
        {
          key: "whatsapp_groups_hydro-civil",
          value: civilGroups,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" },
      );

      // Busca as configurações atuais de whatsapp_settings para preservar os grupos de Barcarena
      try {
        const { data: currentGlobal } = await supabase
          .from("global_settings")
          .select("value")
          .eq("key", "whatsapp_settings")
          .maybeSingle();

        const baseVal = sanitizeJsonObject(currentGlobal?.value, defaultWhatsappSettings);
        settingsToSaveToGlobal = {
          ...baseVal,
          url: settings.url,
          instanceId: settings.instanceId,
          token: (settings.token && settings.token.trim().length > 0 && !settings.token.includes('••••')) ? settings.token : baseVal.token,
          interval: settings.interval,
          adminPhone: settings.adminPhone,
          messageTemplates: settings.messageTemplates || baseVal.messageTemplates,
        };
      } catch (_) {}
    }

    const finalCleanToSave = sanitizeJsonObject(settingsToSaveToGlobal, defaultWhatsappSettings);

    const { error } = await supabase.from("global_settings").upsert(
      {
        key: "whatsapp_settings",
        value: finalCleanToSave,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );

    if (error) {
      console.error("Erro ao salvar configs do whatsapp:", error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    console.error("Erro ao salvar configs do whatsapp:", err);
    return { success: false, error: err.message };
  }
}

export type EquipmentActivity = {
  id: string;
  name: string;
  icon: string;
  color: string;
  categories: string[];
};

export async function getEquipmentActivities(): Promise<EquipmentActivity[]> {
  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("value")
      .eq("key", "equipment_activities")
      .single();

    if (error || !data) {
      return [
        {
          id: "1",
          name: "Lavagem Mirante",
          icon: "Waves",
          color: "bg-zinc-900 border border-zinc-800 text-white",
          categories: [],
        },
        {
          id: "2",
          name: "Irrigação Carretel",
          icon: "Droplet",
          color: "bg-white border border-gray-200 text-gray-900",
          categories: [],
        },
        {
          id: "3",
          name: "Irrigação Faixa 3",
          icon: "Sprout",
          color: "bg-zinc-900 border border-zinc-800 text-white",
          categories: [],
        },
        {
          id: "4",
          name: "Irrigação Faixa 4",
          icon: "Sprout",
          color: "bg-white border border-gray-200 text-gray-900",
          categories: [],
        },
        {
          id: "5",
          name: "Irrigação Faixa 5",
          icon: "Sprout",
          color: "bg-zinc-900 border border-zinc-800 text-white",
          categories: [],
        },
        {
          id: "6",
          name: "Abastecimento do Tanque de Irrigação",
          icon: "Fuel",
          color: "bg-white border border-gray-200 text-gray-900",
          categories: [],
        },
        {
          id: "7",
          name: "Lavagem Vertedouro",
          icon: "Waves",
          color: "bg-zinc-900 border border-zinc-800 text-white",
          categories: [],
        },
        {
          id: "8",
          name: "Umectação de Vias",
          icon: "CloudRain",
          color: "bg-white border border-gray-200 text-gray-900",
          categories: [],
        },
        {
          id: "9",
          name: "Lavagem de Carro",
          icon: "Car",
          color: "bg-zinc-900 border border-zinc-800 text-white",
          categories: [],
        },
      ];
    }

    return data.value as EquipmentActivity[];
  } catch (err) {
    console.error("Erro ao buscar atividades:", err);
    return [];
  }
}

export async function setEquipmentActivities(
  activities: EquipmentActivity[],
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase.from("global_settings").upsert(
      {
        key: "equipment_activities",
        value: activities,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );

    if (error) {
      console.error("Erro ao salvar atividades:", error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    console.error("Erro ao salvar atividades:", err);
    return { success: false, error: err.message };
  }
}
