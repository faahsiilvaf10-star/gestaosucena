import { getWhatsappSettings, WHATSAPP_DEFAULT_GROUPS } from './settings'
import { sendWhatsappTextOnServer, sendWhatsappMediaOnServer } from './whatsapp-api'
import { queueWhatsappMessage, queueWhatsappMedia } from './offline-sync'
import { supabase } from './supabase'
import { toast } from 'sonner'

const EXIT_REASONS_MAP: Record<string, string> = {
  preventive_maintenance: 'Manutenção Preventiva',
  corrective_maintenance: 'Manutenção Corretiva',
  inspection: 'Vistoria',
  external_service: 'Serviço Externo',
  other: 'Outro'
}

export async function sendEntryExitWhatsappNotification(
  type: 'entry' | 'exit',
  equipment: { name: string; id: string; plate_tag?: string },
  actionDateTime: string | Date,
  exitReasonRaw?: string | null,
  exitDescription?: string | null,
  driverName?: string | null
) {
  try {
    const whatsappSettings = await getWhatsappSettings()
    
    // Coletar todos os destinatários configurados (grupo de movimentação e grupo do app motorista)
    const targetNumbers = new Set<string>()
    if (whatsappSettings.equipamentosMovimentacao?.enabled !== false) {
      const num = whatsappSettings.equipamentosMovimentacao?.specificGroupId || whatsappSettings.groupId
      if (num) targetNumbers.add(num)
    }
    if (whatsappSettings.appMotoristaAlerts?.enabled !== false) {
      const num = whatsappSettings.appMotoristaAlerts?.specificGroupId || whatsappSettings.groupId
      if (num) targetNumbers.add(num)
    }

    if (targetNumbers.size === 0) return

    const d = new Date(actionDateTime)
    const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' de ' + d.toLocaleDateString('pt-BR')

    let msg = ''
    if (type === 'entry') {
      msg = whatsappSettings.messageTemplates?.equipamentoEntrada || '🚜 *ENTRADA DE EQUIPAMENTO*\n\n⏰ *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🚙 *Placa:* {placa}\n👤 *Motorista:* {motorista}\n\n_Mensagem automática - Sucena_'
    } else {
      msg = whatsappSettings.messageTemplates?.equipamentoSaida || '🚜 *SAÍDA DE EQUIPAMENTO*\n\n⏰ *Hora:* {hora}\n🚜 *Equipamento:* {equipamento}\n🚙 *Placa:* {placa}\n\n⚠️ *Motivo:* {motivo}\n👤 *Motorista:* {motorista}\n\n_Mensagem automática - Sucena_'
    }

    const eqName = equipment?.name || 'Equipamento'
    const eqPlate = equipment?.plate_tag || 'N/A'
    const eqTag = equipment?.id ? equipment.id.substring(0, 8).toUpperCase() : eqName

    msg = msg.replaceAll('{hora}', hora)
    msg = msg.replaceAll('{equipamento}', eqName)
    msg = msg.replaceAll('{placa}', eqPlate)
    msg = msg.replaceAll('{tag}', eqTag)
    msg = msg.replaceAll('{motorista}', driverName || 'Não informado')

    if (type === 'exit') {
      const reasonLabel = (exitReasonRaw && EXIT_REASONS_MAP[exitReasonRaw]) || exitReasonRaw || 'Não informado'
      const motivoText = exitDescription?.trim() ? `${reasonLabel} - ${exitDescription.trim()}` : reasonLabel
      msg = msg.replaceAll('{motivo}', motivoText)
    }

    // Disparar para cada grupo alvo usando a fila offline-first resiliente
    for (const phone of targetNumbers) {
      try {
        await queueWhatsappMessage(whatsappSettings, phone, msg)
      } catch (err) {
        console.warn(`Falha ao enviar WP movimentação para ${phone}:`, err)
      }
    }
  } catch (error: any) {
    console.error('Error sending Entry/Exit WhatsApp Notification:', error)
    toast.error('Erro no WhatsApp: ' + (error?.message || String(error)))
  }
}

export async function sendPurchaseOrderWhatsappNotification(
  order: any,
  requesterName: string,
  responsiblesList: any[]
) {
  try {
    const whatsappSettings = await getWhatsappSettings()
    if (!whatsappSettings?.purchaseOrders) return

    const { enabled_group, enabled_individual, specificGroupId } = whatsappSettings.purchaseOrders
    if (!enabled_group && !enabled_individual) return

    const groupNumber = specificGroupId || whatsappSettings.groupId
    
    // Formatar itens
    const itemsList = order.items.map((it: any) => `- ${it.quantity} ${it.unit} ${it.product_name} ${it.description ? '('+it.description+')' : ''}`).join('\n')
    const responsiblesNames = responsiblesList.map(r => r.nome).join(', ') || 'Nenhum'

    // Formatar data
    const d = new Date(order.expected_delivery_date)
    const dataEsperada = d.toLocaleDateString('pt-BR')

    // Pega a primeira foto (se houver)
    const firstItemWithImage = order.items.find((it: any) => it.image_path)
    let imageUrl = null
    if (firstItemWithImage && firstItemWithImage.image_path) {
      if (firstItemWithImage.image_path.startsWith('http')) {
        imageUrl = firstItemWithImage.image_path
      } else {
        // Se for só o path do storage
        const { data } = supabase.storage.from('purchase-order-items').getPublicUrl(firstItemWithImage.image_path)
        imageUrl = data.publicUrl
      }
    }
    
    const numStr = order.order_number ? String(order.order_number).padStart(4, '0') : 'Rascunho'

    // Função helper para baixar a imagem em base64 e enviar como Media
    const sendMsg = async (phone: string, template: string) => {
      let msg = template
      msg = msg.replaceAll('{numero_pedido}', numStr)
      msg = msg.replaceAll('{requisitante}', requesterName)
      msg = msg.replaceAll('{responsaveis}', responsiblesNames)
      msg = msg.replaceAll('{data_esperada}', dataEsperada)
      msg = msg.replaceAll('{prioridade}', order.priority)
      msg = msg.replaceAll('{observacoes}', order.notes || 'Nenhuma')
      msg = msg.replaceAll('{itens}', itemsList)

      if (imageUrl) {
        try {
          const imgRes = await fetch(imageUrl)
          const blob = await imgRes.blob()
          
          // Converter Blob para Base64 usando FileReader no Client Side
          const base64DataUri = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onloadend = () => resolve(reader.result as string)
            reader.onerror = reject
            reader.readAsDataURL(blob)
          })

          await sendWhatsappMediaOnServer({
            data: {
              url: whatsappSettings.url,
              instanceId: whatsappSettings.instanceId,
              token: whatsappSettings.token,
              phone: phone,
              caption: msg,
              base64Media: base64DataUri,
              fileName: 'pedido.jpg'
            }
          })
          return
        } catch (e) {
          console.error("Falha ao enviar media, caindo pro envio de texto", e)
        }
      }

      // Fallback para texto sem imagem
      await sendWhatsappTextOnServer({
        data: {
          url: whatsappSettings.url,
          instanceId: whatsappSettings.instanceId,
          token: whatsappSettings.token,
          phone: phone,
          text: msg
        }
      })
    }

    // 1. Enviar para o GRUPO
    if (enabled_group && groupNumber) {
      const groupTemplate = whatsappSettings.messageTemplates?.pedidoCompraGrupo || '📦 *NOVO PEDIDO DE COMPRA #{numero_pedido}*\n\n👤 *Requisitante:* {requisitante}\n👥 *Responsável(is):* {responsaveis}\n📅 *Data Esperada:* {data_esperada}\n🚨 *Prioridade:* {prioridade}\n📝 *Observações:* {observacoes}\n\n*Itens do Pedido:*\n{itens}\n\n_Mensagem automática - Sucena_'
      await sendMsg(groupNumber, groupTemplate)
    }

    // 2. Enviar para o INDIVIDUAL (Responsaveis)
    if (enabled_individual && responsiblesList.length > 0) {
      const individualTemplate = whatsappSettings.messageTemplates?.pedidoCompraIndividual || '📦 *NOVO PEDIDO DE COMPRA #{numero_pedido} ATRIBUÍDO A VOCÊ*\n\n👤 *Requisitante:* {requisitante}\n📅 *Data Esperada:* {data_esperada}\n🚨 *Prioridade:* {prioridade}\n📝 *Observações:* {observacoes}\n\n*Itens do Pedido:*\n{itens}\n\n_Acesse o sistema para mais detalhes._'
      
      for (const resp of responsiblesList) {
        if (resp.telefone || resp.phone) {
          // Limpa tudo menos numeros
          const cleanPhone = (resp.telefone || resp.phone).replace(/\D/g, '')
          if (cleanPhone.length >= 10) {
            let phoneToApp = cleanPhone
            if (!phoneToApp.startsWith('55')) phoneToApp = '55' + phoneToApp
            await sendMsg(phoneToApp, individualTemplate)
          }
        }
      }
    }
  } catch (error: any) {
    console.error('Error sending Purchase Order WhatsApp Notification:', error)
  }
}

export async function sendDelayedPurchaseOrderWhatsappNotification(
  order: any,
  requesterName?: string,
  responsiblesList?: any[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const whatsappSettings = await getWhatsappSettings()
    if (!whatsappSettings?.url || !whatsappSettings?.token) {
      return { success: false, error: 'Configurações da W-API não configuradas no Admin.' }
    }

    const targetGroup = whatsappSettings.purchaseOrders?.specificGroupId || whatsappSettings.groupId || WHATSAPP_DEFAULT_GROUPS.ESTOQUE
    if (!targetGroup) {
      return { success: false, error: 'Nenhum grupo de WhatsApp configurado para pedidos de compra.' }
    }

    // Resolver Requisitante se não informado
    let reqName = requesterName
    if (!reqName) {
      if (order.requester?.nome) {
        reqName = order.requester.nome
      } else if (order.requester_user_id) {
        try {
          const { data: usersData } = await supabase.rpc('get_active_system_users')
          const found = (usersData || []).find((u: any) => u.id === order.requester_user_id)
          reqName = found?.nome || 'Requisitante'
        } catch {
          reqName = 'Requisitante'
        }
      } else {
        reqName = 'Requisitante'
      }
    }

    // Resolver Responsáveis se não informados
    let respList = responsiblesList
    if (!respList || respList.length === 0) {
      if (order.responsibles && order.responsibles.length > 0) {
        respList = order.responsibles
      } else if (order.responsible) {
        respList = [order.responsible]
      } else {
        respList = []
      }
    }
    const responsiblesNames = respList.map((r: any) => r.nome).filter(Boolean).join(', ') || 'Nenhum informado'

    // Formatar itens
    const items = order.items || []
    const itemsList = items.length > 0
      ? items.map((it: any) => `• ${it.quantity} ${it.unit || 'UN'} - ${it.product_name}${it.description ? ' (' + it.description + ')' : ''}`).join('\n')
      : 'Itens não especificados'

    // Formatar data esperada e calcular dias de atraso
    const expDate = order.expected_delivery_date ? new Date(order.expected_delivery_date) : new Date()
    const dataEsperada = expDate.toLocaleDateString('pt-BR')
    const diffMs = new Date().getTime() - expDate.getTime()
    const diasAtrasoCalc = Math.floor(diffMs / (1000 * 60 * 60 * 24))
    const diasAtraso = diasAtrasoCalc > 0 ? diasAtrasoCalc : 1

    const numStr = order.order_number ? String(order.order_number).padStart(4, '0') : 'Rascunho'

    // Coletar todas as fotos dos itens solicitados no pedido
    let finalItems = items
    if ((!finalItems || finalItems.length === 0) && order.id) {
      try {
        const { data: dbItems } = await supabase
          .from('al_purchase_order_items')
          .select('*')
          .eq('purchase_order_id', order.id)
        if (dbItems && dbItems.length > 0) {
          finalItems = dbItems
        }
      } catch (err) {
        console.warn('Erro ao carregar itens do pedido para envio de fotos:', err)
      }
    }

    const itemsWithImages = (finalItems || []).filter((it: any) => Boolean(it.image_path))
    const imagesToSend: Array<{ url: string; caption: string; itemName: string }> = []

    for (let i = 0; i < itemsWithImages.length; i++) {
      const it = itemsWithImages[i]
      let imgUrl = ''
      if (it.image_path.startsWith('http')) {
        imgUrl = it.image_path
      } else {
        const { data } = supabase.storage.from('purchase-order-items').getPublicUrl(it.image_path)
        imgUrl = data?.publicUrl || ''
      }
      if (imgUrl) {
        imagesToSend.push({
          url: imgUrl,
          caption: '', // preenchida abaixo após montar msg
          itemName: it.product_name
        })
      }
    }

    const defaultTemplate =
      "🚨 *ALERTA: PEDIDO DE COMPRA EM ATRASO #{numero_pedido}* 🚨\n\n⚠️ *Atenção:* Este pedido ultrapassou a data prevista de entrega e encontra-se pendente!\n\n📋 *Pedido:* #{numero_pedido}\n📊 *Status Atual:* {status}\n🚨 *Prioridade:* {prioridade}\n📅 *Data Prevista:* {data_esperada}\n⏳ *Dias em Atraso:* {dias_atraso} dia(s)\n👤 *Requisitante:* {requisitante}\n👥 *Responsável(is):* {responsaveis}\n📝 *Observações:* {observacoes}\n\n🛒 *Itens Solicitados:*\n{itens}\n\n⚠️ _Favor verificar com urgência o andamento deste pedido junto aos fornecedores/compras._\n_Mensagem automática - Sucena_"

    let msg = whatsappSettings.messageTemplates?.pedidoCompraAtrasado || defaultTemplate
    msg = msg.replaceAll('{numero_pedido}', numStr)
    msg = msg.replaceAll('{status}', order.status || 'Em Aberto')
    msg = msg.replaceAll('{prioridade}', order.priority || 'Normal')
    msg = msg.replaceAll('{data_esperada}', dataEsperada)
    msg = msg.replaceAll('{dias_atraso}', String(diasAtraso))
    msg = msg.replaceAll('{requisitante}', reqName)
    msg = msg.replaceAll('{responsaveis}', responsiblesNames)
    msg = msg.replaceAll('{observacoes}', order.notes || 'Nenhuma')
    msg = msg.replaceAll('{itens}', itemsList)

    // Ajustar legendas das imagens (a primeira carrega o alerta completo; as demais o rótulo do item)
    for (let i = 0; i < imagesToSend.length; i++) {
      const it = itemsWithImages[i]
      imagesToSend[i].caption =
        i === 0
          ? msg
          : `📸 *Item ${i + 1}/${imagesToSend.length} do Pedido #${numStr}:*\n• ${it.quantity} ${it.unit || 'UN'} - ${it.product_name}${it.description ? ' (' + it.description + ')' : ''}`
    }

    const sendMsg = async (phone: string) => {
      if (imagesToSend.length > 0) {
        try {
          for (let idx = 0; idx < imagesToSend.length; idx++) {
            const itemImg = imagesToSend[idx]
            try {
              const imgRes = await fetch(itemImg.url)
              const blob = await imgRes.blob()
              let base64DataUri = ''

              if (typeof FileReader !== 'undefined') {
                base64DataUri = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader()
                  reader.onloadend = () => resolve(reader.result as string)
                  reader.onerror = reject
                  reader.readAsDataURL(blob)
                })
              } else if (typeof Buffer !== 'undefined') {
                const arrayBuffer = await blob.arrayBuffer()
                const base64 = Buffer.from(arrayBuffer).toString('base64')
                base64DataUri = `data:${blob.type || 'image/jpeg'};base64,${base64}`
              }

              await sendWhatsappMediaOnServer({
                data: {
                  url: whatsappSettings.url,
                  instanceId: whatsappSettings.instanceId,
                  token: whatsappSettings.token,
                  phone: phone,
                  caption: itemImg.caption,
                  base64Media: base64DataUri,
                  imageUrl: itemImg.url,
                  fileName: `pedido_${numStr}_item_${idx + 1}.jpg`
                }
              })
            } catch (mediaErr) {
              console.warn(`Falha ao enviar imagem ${idx + 1} do pedido atrasado:`, mediaErr)
              if (idx === 0) {
                await sendWhatsappTextOnServer({
                  data: {
                    url: whatsappSettings.url,
                    instanceId: whatsappSettings.instanceId,
                    token: whatsappSettings.token,
                    phone: phone,
                    text: msg
                  }
                })
              }
            }
          }
          return
        } catch (e) {
          console.warn("Falha geral ao enviar mídias de atraso, caindo pro envio de texto:", e)
        }
      }

      await sendWhatsappTextOnServer({
        data: {
          url: whatsappSettings.url,
          instanceId: whatsappSettings.instanceId,
          token: whatsappSettings.token,
          phone: phone,
          text: msg
        }
      })
    }

    // 1. Enviar para o Grupo de compras/estoque
    await sendMsg(targetGroup)

    // 2. Enviar para o individual dos responsáveis se configurado
    if (whatsappSettings.purchaseOrders?.enabled_individual && respList.length > 0) {
      for (const resp of respList) {
        const rawPhone = resp.telefone || resp.phone
        if (rawPhone) {
          const cleanPhone = String(rawPhone).replace(/\D/g, '')
          if (cleanPhone.length >= 10) {
            const phoneToApp = cleanPhone.startsWith('55') ? cleanPhone : '55' + cleanPhone
            try {
              await sendMsg(phoneToApp)
            } catch (pErr) {
              console.warn(`Falha ao enviar alerta de atraso para responsável individual ${phoneToApp}:`, pErr)
            }
          }
        }
      }
    }

    return { success: true }
  } catch (error: any) {
    console.error('Error sending Delayed Purchase Order WhatsApp Notification:', error)
    return { success: false, error: error?.message || 'Falha ao reenviar notificação no WhatsApp' }
  }
}

export async function sendEpiRequisitionWhatsappNotification(params: {
  authorizerName: string;
  authorizerMatricula?: string;
  employeeName: string;
  employeeCargo?: string;
  employeeMatricula?: string;
  destinationArea?: string;
  reason?: string;
  items: Array<{
    name: string;
    quantity: number | string;
    productId?: string;
    remainingStock?: number;
    minStock?: number;
    unit?: string;
    isBelowMin?: boolean;
  }>;
  dateStr?: string;
  receiptBase64?: string;
  receiptImageUrl?: string | null;
}): Promise<{ success: boolean; error?: string; queued?: boolean; mode?: 'media' | 'text' | 'queued' }> {
  try {
    const settings = await getWhatsappSettings();
    if (!settings.url || !settings.token) {
      return { success: false, error: 'Configurações do WhatsApp não estão preenchidas (URL ou Token ausentes no Admin).' };
    }

    if (!settings.requisitionAlerts?.enabled) {
      return { success: false, error: 'O envio automático de requisições de EPI está desativado na aba WhatsApp do painel Admin.' };
    }

    const groupId = (settings.requisitionAlerts.specificGroupId || settings.groupId || '').trim();
    if (!groupId) {
      return { success: false, error: 'Nenhum ID de grupo do WhatsApp configurado para receber alertas de requisição.' };
    }

    const { format } = await import('date-fns');
    const dateStr = params.dateStr || format(new Date(), 'dd/MM/yyyy');

    // Se algum item não tiver o saldo em estoque, busca no banco de dados para garantir precisão
    const itemsWithStock = await Promise.all(params.items.map(async (it) => {
      let rem = it.remainingStock;
      let min = it.minStock;
      let unit = it.unit || 'un';
      let isBelow = it.isBelowMin;

      if (rem === undefined && (it.productId || it.name)) {
        try {
          let q = supabase.from('al_products').select('id, name, current_quantity, min_stock, unit_of_measure');
          if (it.productId) {
            q = q.eq('id', it.productId);
          } else {
            q = q.ilike('name', it.name.trim());
          }
          const { data: prods } = await q.limit(1);
          if (prods && prods.length > 0) {
            const p = prods[0];
            rem = Number(p.current_quantity) || 0;
            const rawMin = Number(p.min_stock) || 0;
            min = rawMin >= 1000 ? 5 : rawMin;
            unit = p.unit_of_measure || 'un';
            isBelow = min > 0 && rem <= min;
          }
        } catch (_) {}
      }

      const safeMin = (min !== undefined && min >= 1000) ? 5 : min;
      return {
        ...it,
        remainingStock: rem,
        minStock: safeMin,
        unit,
        isBelowMin: isBelow ?? (safeMin !== undefined && safeMin > 0 && rem !== undefined && rem <= safeMin)
      };
    }));

    const itemsList = itemsWithStock.length > 0
      ? itemsWithStock.map(it => {
          const nome = it.name || 'Desconhecido';
          const qtd = it.quantity;
          const unit = (it.unit || 'UN').toUpperCase();

          if (it.remainingStock !== undefined) {
            return `  - ${nome} (${qtd}) — Restam no estoque: ${it.remainingStock} ${unit}`;
          }
          return `  - ${nome} (${qtd})`;
        }).join('\n')
      : '  - 1 item';

    // Alerta de itens que ultrapassaram o estoque mínimo
    const itensAbaixoMinimo = itemsWithStock.filter(it => 
      it.isBelowMin || (it.minStock !== undefined && it.minStock > 0 && it.remainingStock !== undefined && it.remainingStock <= it.minStock)
    );

    let observacaoEstoque = '';
    if (itensAbaixoMinimo.length > 0) {
      const avisos = itensAbaixoMinimo.map(it => 
        `• *${it.name}:* restam apenas *${it.remainingStock} ${(it.unit || 'UN').toUpperCase()}* no almoxarifado. Reposição necessária!`
      ).join('\n');
      observacaoEstoque = `\n\n⚠️ *OBSERVAÇÃO:* O estoque atingiu o nível de reposição:\n${avisos}`;
    }

    let caption = settings.messageTemplates?.requisicaoEpi ||
      '🦺 *TROCA DE EPI*\n\n📅 *Data:* {data}\n👤 *Funcionário:* {nome}\n💼 *Função:* {cargo}\n🆔 *Matrícula:* {matricula}\n📝 *Motivo:* {motivo}\n✅ *Autorizado por:* {autorizador} ({matricula_autorizador})\n\n*Itens:*\n{itens}{observacao_estoque}';

    caption = caption
      .replaceAll('{data}', dateStr)
      .replaceAll('{nome}', params.employeeName || 'Não informado')
      .replaceAll('{cargo}', params.employeeCargo || '-')
      .replaceAll('{matricula}', params.employeeMatricula || '-')
      .replaceAll('{motivo}', params.reason || 'Substituição / Entrega periódica')
      .replaceAll('{autorizador}', params.authorizerName || 'Almoxarifado')
      .replaceAll('{matricula_autorizador}', params.authorizerMatricula || '-')
      .replaceAll('{area}', params.destinationArea || 'Almoxarifado')
      .replaceAll('{itens}', itemsList);

    if (caption.includes('{observacao_estoque}')) {
      caption = caption.replaceAll('{observacao_estoque}', observacaoEstoque);
    } else if (observacaoEstoque) {
      caption += observacaoEstoque;
    }

    // Se houver recibo como imagem (base64 ou URL pública), tenta enviar como imagem/mídia
    let base64ToSend = params.receiptBase64;

    // Se não tiver base64 mas tiver URL pública do comprovante no cliente, tenta obter o base64 para contingência
    if (!base64ToSend && params.receiptImageUrl && typeof window !== 'undefined' && typeof FileReader !== 'undefined') {
      try {
        const imgRes = await fetch(params.receiptImageUrl, { signal: AbortSignal.timeout(4000) });
        if (imgRes.ok) {
          const blob = await imgRes.blob();
          base64ToSend = await new Promise<string>((res, rej) => {
            const reader = new FileReader();
            reader.onloadend = () => res(reader.result as string);
            reader.onerror = rej;
            reader.readAsDataURL(blob);
          });
        }
      } catch (imgFetchErr) {
        // Não é fatal: se o fetch falhar no cliente por CORS, o servidor cuidará do download da URL
        console.warn('Não foi possível pré-carregar imagem no cliente via URL (o servidor fará o envio):', imgFetchErr);
      }
    }

    const hasMedia = Boolean(base64ToSend || params.receiptImageUrl);

    // 1. Tenta envio com imagem/mídia diretamente no servidor
    if (hasMedia) {
      try {
        const res = await sendWhatsappMediaOnServer({
          data: {
            url: settings.url,
            token: settings.token,
            instanceId: settings.instanceId,
            phone: groupId,
            caption,
            base64Media: base64ToSend || '',
            imageUrl: params.receiptImageUrl || undefined,
            fileName: 'recibo-epi.jpg'
          }
        });
        if (res.success) {
          return { success: true, mode: 'media' };
        }
      } catch (mediaErr: any) {
        console.warn('Falha no envio de mídia direto via WhatsApp API, tentando fila resiliente de mídia:', mediaErr?.message || mediaErr);
      }

      // Se falhou o envio direto de mídia, enfileira a MÍDIA na fila offline para garantir que vá como imagem no WhatsApp
      try {
        const queueRes = await queueWhatsappMedia(
          settings,
          groupId,
          caption,
          base64ToSend || '',
          'recibo-epi.jpg',
          params.receiptImageUrl || undefined
        );
        if (queueRes.success) {
          return { success: true, queued: true, mode: 'queued' };
        }
      } catch (queueMediaErr) {
        console.warn('Falha ao enfileirar mídia de EPI, tentando fallback de texto:', queueMediaErr);
      }
    }

    // 2. Fallback: envio em formato de texto estruturado (sem links soltos na mensagem)
    const textToSend = caption;

    try {
      const textRes = await sendWhatsappTextOnServer({
        data: {
          url: settings.url,
          token: settings.token,
          instanceId: settings.instanceId,
          phone: groupId,
          text: textToSend
        }
      });
      if (textRes.success) {
        return { success: true, mode: 'text' };
      }
    } catch (textErr: any) {
      console.warn('Envio direto de texto falhou, colocando na fila offline:', textErr?.message || textErr);
    }

    // 3. Fallback resiliente: enfileirar na fila offline-first do sistema
    try {
      await queueWhatsappMessage(settings, groupId, textToSend);
      return { success: true, queued: true, mode: 'queued' };
    } catch (queueErr: any) {
      return { success: false, error: queueErr?.message || 'Falha geral ao despachar WhatsApp' };
    }
  } catch (err: any) {
    console.error('Erro em sendEpiRequisitionWhatsappNotification:', err);
    return { success: false, error: err?.message || 'Erro inesperado ao enviar WhatsApp' };
  }
}

/**
 * Envia notificação de alteração de quantidade de estoque no WhatsApp
 */
export async function sendStockQuantityChangeWhatsappNotification(params: {
  responsibleName: string;
  productName: string;
  productCode?: string;
  previousQuantity: number;
  newQuantity: number;
  unitOfMeasure: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const settings = await getWhatsappSettings();
    if (!settings?.url || !settings?.token) {
      return { success: false, error: 'Configurações do WhatsApp não estão preenchidas.' };
    }

    if (!settings.estoqueAlteracao?.enabled) {
      return { success: false, error: 'O envio de notificações de alteração de estoque está desativado.' };
    }

    const groupId = (settings.estoqueAlteracao.specificGroupId || settings.groupId || '').trim();
    if (!groupId) {
      return { success: false, error: 'Nenhum ID de grupo do WhatsApp configurado.' };
    }

    const diff = params.newQuantity - params.previousQuantity;
    const diffStr = diff > 0 ? `+${diff}` : `${diff}`;

    let msg = settings.messageTemplates?.estoqueAlteracao ||
      '📝 *ALTERAÇÃO DE ESTOQUE*\n\n👤 *Responsável:* {responsavel}\n📦 *Produto:* {produto}\n🏷️ *Código:* {codigo}\n\n🔄 *Quantidade anterior:* {quantidade_anterior} {unidade}\n➡️ *Nova quantidade:* {nova_quantidade} {unidade}\n📝 *Diferença:* {diferenca} {unidade}\n\n_Mensagem automática - Sucena_';

    msg = msg
      .replaceAll('{responsavel}', params.responsibleName || 'Não identificado')
      .replaceAll('{produto}', params.productName)
      .replaceAll('{codigo}', params.productCode || '-')
      .replaceAll('{quantidade_anterior}', String(params.previousQuantity))
      .replaceAll('{nova_quantidade}', String(params.newQuantity))
      .replaceAll('{unidade}', params.unitOfMeasure)
      .replaceAll('{diferenca}', diffStr);

    try {
      await sendWhatsappTextOnServer({
        data: {
          url: settings.url,
          token: settings.token,
          instanceId: settings.instanceId,
          phone: groupId,
          text: msg
        }
      });
      return { success: true };
    } catch (sendErr: any) {
      console.warn('Falha no envio direto, tentando fila offline:', sendErr?.message || sendErr);
    }

    // Fallback: enfileirar na fila offline-first
    try {
      await queueWhatsappMessage(settings, groupId, msg);
      return { success: true };
    } catch (queueErr: any) {
      return { success: false, error: queueErr?.message || 'Falha ao enfileirar mensagem' };
    }
  } catch (err: any) {
    console.error('Erro em sendStockQuantityChangeWhatsappNotification:', err);
    return { success: false, error: err?.message || 'Erro inesperado' };
  }
}

/**
 * Envia alerta de estoque mínimo no WhatsApp
 */
export async function sendStockMinAlertWhatsappNotification(params: {
  productName: string;
  productCode?: string;
  location?: string;
  currentQuantity: number;
  minStock: number;
  unitOfMeasure: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const settings = await getWhatsappSettings();
    if (!settings?.url || !settings?.token) {
      return { success: false, error: 'Configurações do WhatsApp não estão preenchidas.' };
    }

    if (!settings.estoqueMinimo?.enabled) {
      return { success: false, error: 'O envio de alertas de estoque mínimo está desativado.' };
    }

    const groupId = (settings.estoqueMinimo.specificGroupId || settings.groupId || '').trim();
    if (!groupId) {
      return { success: false, error: 'Nenhum ID de grupo do WhatsApp configurado.' };
    }

    let msg = settings.messageTemplates?.estoqueMinimo ||
      '⚠️ *ALERTA: ESTOQUE MÍNIMO* ⚠️\n\n📦 *Produto:* {produto}\n🏷️ *Código:* {codigo}\n📍 *Localização:* {localizacao}\n\n🔴 *Quantidade atual:* {quantidade_atual} {unidade}\n📉 *Estoque mínimo:* {estoque_minimo} {unidade}\n\n_Reponha o estoque o mais rápido possível._\n\n_Mensagem automática - Sucena_';

    msg = msg
      .replaceAll('{produto}', params.productName)
      .replaceAll('{codigo}', params.productCode || '-')
      .replaceAll('{localizacao}', params.location || '-')
      .replaceAll('{quantidade_atual}', String(params.currentQuantity))
      .replaceAll('{estoque_minimo}', String(params.minStock))
      .replaceAll('{unidade}', params.unitOfMeasure);

    try {
      await sendWhatsappTextOnServer({
        data: {
          url: settings.url,
          token: settings.token,
          instanceId: settings.instanceId,
          phone: groupId,
          text: msg
        }
      });
      return { success: true };
    } catch (sendErr: any) {
      console.warn('Falha no envio direto, tentando fila offline:', sendErr?.message || sendErr);
    }

    // Fallback: enfileirar na fila offline-first
    try {
      await queueWhatsappMessage(settings, groupId, msg);
      return { success: true };
    } catch (queueErr: any) {
      return { success: false, error: queueErr?.message || 'Falha ao enfileirar mensagem' };
    }
  } catch (err: any) {
    console.error('Erro em sendStockMinAlertWhatsappNotification:', err);
    return { success: false, error: err?.message || 'Erro inesperado' };
  }
}

