import { getWhatsappSettings } from './settings'
import { sendWhatsappTextOnServer } from './whatsapp-api'
import { supabase } from './supabase'
import { getEquipmentMobilizationMap, isEquipmentDemobilized } from './equipamentos/mobilizacao'

export function fmtDataBr(dateStr: string | null | undefined): string {
  if (!dateStr) return '-'
  const [y, m, d] = dateStr.split('-')
  if (!y || !m || !d) return dateStr
  return `${d}/${m}/${y}`
}

/**
 * Equipamento desmobilizado não gera mais nenhuma informação no grupo nem
 * alerta de vistoria/laudo — nem vencendo, nem vencido/atrasado. A guarda
 * fica aqui (última linha) além do filtro de quem chama: confere o status
 * atual no banco + o mapa de mobilização, sem depender do estado da tela.
 */
async function equipamentoEstaDesmobilizado(equipmentId?: string): Promise<boolean> {
  if (!equipmentId) return false
  try {
    const [{ data: row }, mobMap] = await Promise.all([
      supabase
        .from('eq_equipments')
        .select('id, status, last_exit_reason')
        .eq('id', equipmentId)
        .maybeSingle(),
      getEquipmentMobilizationMap(),
    ])
    return isEquipmentDemobilized(row || { id: equipmentId }, mobMap)
  } catch {
    return false
  }
}

/**
 * Dispara notificação no grupo do WhatsApp quando uma vistoria/laudo de equipamento estiver vencendo em 20 dias
 */
export async function notificarVistoriaEquipamento20Dias(params: {
  eqName: string
  plateTag: string
  docType: string
  expiryDate: string
  daysRemaining: number
  equipmentId?: string
}): Promise<boolean> {
  try {
    if (await equipamentoEstaDesmobilizado(params.equipmentId)) {
      console.info('[Vistoria WhatsApp] Equipamento desmobilizado — alerta de 20 dias suprimido:', params.eqName)
      return false
    }

    const settings = await getWhatsappSettings()

    if (settings.vistoriasEquipamentos?.enabled_20_dias === false) {
      console.info('[Vistoria WhatsApp] Alerta de 20 dias desativado nas configurações.')
      return false
    }

    const targetGroup = settings.vistoriasEquipamentos?.specificGroupId || settings.groupId
    if (!targetGroup || !settings.url || !settings.token) {
      console.warn('[Vistoria WhatsApp] WhatsApp não configurado para envio.')
      return false
    }

    let msg =
      settings.messageTemplates?.vistoriaEquipamentoVencendo20Dias ||
      "⏳ *AVISO: VISTORIA DE EQUIPAMENTO VENCENDO EM {dias_restantes} DIAS* ⏳\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {placa_tag}\n📋 *Tipo de Vistoria / Laudo:* {tipo_vistoria}\n📅 *Data de Vencimento:* {data_vencimento}\n⏳ *Prazo Restante:* Faltam {dias_restantes} dia(s) para o vencimento!\n\n⚠️ _Por favor, providencie a renovação do laudo/manutenção com antecedência para evitar paralisação do equipamento na obra._\n_Mensagem automática - Sucena / Hydro Reabilitação_"

    // Se o template legado contiver a frase estática com 20 dias, ajusta dinamicamente para {dias_restantes}
    if (msg.includes('VENCENDO EM 20 DIAS')) {
      msg = msg.replace('VENCENDO EM 20 DIAS', 'VENCENDO EM {dias_restantes} DIAS')
    }

    msg = msg.replaceAll('{equipamento}', params.eqName || 'Equipamento')
    msg = msg.replaceAll('{placa_tag}', params.plateTag || '-')
    msg = msg.replaceAll('{tipo_vistoria}', params.docType || 'Vistoria Geral')
    msg = msg.replaceAll('{data_vencimento}', fmtDataBr(params.expiryDate))
    msg = msg.replaceAll('{dias_restantes}', String(params.daysRemaining))

    await sendWhatsappTextOnServer({
      data: {
        url: settings.url,
        token: settings.token,
        instanceId: settings.instanceId,
        phone: targetGroup,
        text: msg,
      },
    })

    const env = typeof window !== 'undefined' ? localStorage.getItem('sucena_environment') || 'barcarena' : 'barcarena'
    await supabase.from('system_activities').insert({
      module: 'Equipamentos',
      action: `[WHATSAPP 20 DIAS] Vistoria ${params.docType} de ${params.eqName} (${params.plateTag}) vence em ${params.daysRemaining} dias (${fmtDataBr(params.expiryDate)})`,
      user_name: 'Sistema Automático',
      environment: env,
    })

    return true
  } catch (err) {
    console.error('[Vistoria WhatsApp] Erro ao notificar 20 dias:', err)
    return false
  }
}

/**
 * Dispara notificação no grupo do WhatsApp quando uma vistoria/laudo de equipamento estiver vencendo em 1 dia (amanhã)
 */
export async function notificarVistoriaEquipamento1Dia(params: {
  eqName: string
  plateTag: string
  docType: string
  expiryDate: string
  daysRemaining: number
  equipmentId?: string
}): Promise<boolean> {
  try {
    if (await equipamentoEstaDesmobilizado(params.equipmentId)) {
      console.info('[Vistoria WhatsApp] Equipamento desmobilizado — alerta de 1 dia suprimido:', params.eqName)
      return false
    }

    const settings = await getWhatsappSettings()

    if (settings.vistoriasEquipamentos?.enabled_1_dia === false) {
      console.info('[Vistoria WhatsApp] Alerta de 1 dia desativado nas configurações.')
      return false
    }

    const targetGroup = settings.vistoriasEquipamentos?.specificGroupId || settings.groupId
    if (!targetGroup || !settings.url || !settings.token) {
      console.warn('[Vistoria WhatsApp] WhatsApp não configurado para envio.')
      return false
    }

    let msg =
      settings.messageTemplates?.vistoriaEquipamentoVencendo1Dia ||
      "🚨 *URGENTE: VISTORIA DE EQUIPAMENTO VENCE AMANHÃ (1 DIA)* 🚨\n\n🚜 *Equipamento:* {equipamento}\n🏷️ *Placa / TAG:* {placa_tag}\n📋 *Tipo de Vistoria / Laudo:* {tipo_vistoria}\n📅 *Data de Vencimento:* {data_vencimento} (AMANHÃ!)\n⏳ *Prazo Restante:* Resta apenas {dias_restantes} dia!\n\n⚠️ _Atenção: O equipamento ficará impedido de operar na obra se a vistoria/laudo expirar sem renovação!_\n_Mensagem automática - Sucena / Hydro Reabilitação_"

    msg = msg.replaceAll('{equipamento}', params.eqName || 'Equipamento')
    msg = msg.replaceAll('{placa_tag}', params.plateTag || '-')
    msg = msg.replaceAll('{tipo_vistoria}', params.docType || 'Vistoria Geral')
    msg = msg.replaceAll('{data_vencimento}', fmtDataBr(params.expiryDate))
    msg = msg.replaceAll('{dias_restantes}', String(params.daysRemaining))

    await sendWhatsappTextOnServer({
      data: {
        url: settings.url,
        token: settings.token,
        instanceId: settings.instanceId,
        phone: targetGroup,
        text: msg,
      },
    })

    const env = typeof window !== 'undefined' ? localStorage.getItem('sucena_environment') || 'barcarena' : 'barcarena'
    await supabase.from('system_activities').insert({
      module: 'Equipamentos',
      action: `[WHATSAPP 1 DIA] Vistoria ${params.docType} de ${params.eqName} (${params.plateTag}) vence amanhã (${fmtDataBr(params.expiryDate)})`,
      user_name: 'Sistema Automático',
      environment: env,
    })

    return true
  } catch (err) {
    console.error('[Vistoria WhatsApp] Erro ao notificar 1 dia:', err)
    return false
  }
}
