import { describe, it, expect, vi, beforeEach } from 'vitest'
import { sendEpiRequisitionWhatsappNotification } from './whatsappHelpers'
import * as settingsMod from './settings'
import * as whatsappApiMod from './whatsapp-api'
import * as offlineSyncMod from './offline-sync'
import { supabase } from './supabase'

describe('sendEpiRequisitionWhatsappNotification', () => {
  let sentTexts: Array<{ phone: string; text: string }> = []
  let sentMedia: Array<{ phone: string; caption: string; base64Media?: string; imageUrl?: string; fileName?: string }> = []
  let queuedMedia: Array<{ phone: string; caption: string; base64Media?: string; imageUrl?: string; fileName?: string }> = []

  beforeEach(() => {
    sentTexts = []
    sentMedia = []
    queuedMedia = []
    vi.restoreAllMocks()

    vi.spyOn(settingsMod, 'getWhatsappSettings').mockResolvedValue({
      url: 'https://api.w-api.app/v1',
      instanceId: 'inst_1',
      token: 'tok_1',
      groupId: 'almoxarifado@g.us',
      requisitionAlerts: {
        enabled: true,
        specificGroupId: 'almoxarifado@g.us',
      },
      messageTemplates: {
        requisicaoEpi: '🦺 *TROCA DE EPI*\n👤 *Funcionário:* {nome}\n💼 *Função:* {cargo}\n*Itens:*\n{itens}',
      },
    } as any)

    vi.spyOn(whatsappApiMod, 'sendWhatsappTextOnServer').mockImplementation(async ({ data }: any) => {
      sentTexts.push({ phone: data.phone, text: data.text })
      return { success: true } as any
    })

    vi.spyOn(whatsappApiMod, 'sendWhatsappMediaOnServer').mockImplementation(async ({ data }: any) => {
      sentMedia.push({
        phone: data.phone,
        caption: data.caption,
        base64Media: data.base64Media,
        imageUrl: data.imageUrl,
        fileName: data.fileName,
      })
      return { success: true } as any
    })

    vi.spyOn(offlineSyncMod, 'queueWhatsappMedia').mockImplementation(async (_settings: any, phone: string, caption: string, base64Media: string, fileName: string, imageUrl?: string) => {
      queuedMedia.push({ phone, caption, base64Media, fileName, imageUrl })
      return { success: true } as any
    })

    vi.spyOn(supabase, 'from').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [] }),
    } as any)
  })

  it('deve enviar a imagem diretamente ao grupo do WhatsApp quando receiptBase64 for fornecido', async () => {
    const res = await sendEpiRequisitionWhatsappNotification({
      authorizerName: 'Carlos Almoxarife',
      employeeName: 'João da Silva',
      employeeCargo: 'Operador de Máquinas',
      employeeMatricula: '1234',
      dateStr: '30/11/2026',
      items: [{ name: 'Bota de Segurança', quantity: 1, remainingStock: 10, minStock: 2, unit: 'par' }],
      receiptBase64: 'data:image/jpeg;base64,fakeimage123',
    })

    expect(res.success).toBe(true)
    expect(res.mode).toBe('media')
    expect(sentMedia).toHaveLength(1)
    expect(sentMedia[0].phone).toBe('almoxarifado@g.us')
    expect(sentMedia[0].base64Media).toBe('data:image/jpeg;base64,fakeimage123')
    expect(sentMedia[0].caption).toContain('João da Silva')
    // Não deve conter link solto de comprovante
    expect(sentMedia[0].caption).not.toContain('📄 *Comprovante:*')
    expect(sentTexts).toHaveLength(0)
  }, 30000)

  it('deve enviar como mídia direta usando imageUrl mesmo sem base64 (ex: reenvio na tabela de requisições)', async () => {
    const res = await sendEpiRequisitionWhatsappNotification({
      authorizerName: 'Carlos Almoxarife',
      employeeName: 'Maria Santos',
      employeeCargo: 'Pedreiro',
      items: [{ name: 'Luva de Vaqueta', quantity: 2, remainingStock: 5, minStock: 1, unit: 'par' }],
      receiptImageUrl: 'https://xyz.supabase.co/storage/v1/object/public/epi-requisitions/recibo_123.jpg',
    })

    expect(res.success).toBe(true)
    expect(res.mode).toBe('media')
    expect(sentMedia).toHaveLength(1)
    expect(sentMedia[0].imageUrl).toBe('https://xyz.supabase.co/storage/v1/object/public/epi-requisitions/recibo_123.jpg')
    // Garante que a legenda da foto não carrega o link solto
    expect(sentMedia[0].caption).not.toContain('📄 *Comprovante:*')
    // Não deve ter caído para envio de mensagem de texto com link
    expect(sentTexts).toHaveLength(0)
  }, 15000)

  it('deve recorrer a fila de mídia resiliente (queueWhatsappMedia) caso sendWhatsappMediaOnServer falhe', async () => {
    vi.spyOn(whatsappApiMod, 'sendWhatsappMediaOnServer').mockRejectedValueOnce(new Error('W-API timeout'))

    const res = await sendEpiRequisitionWhatsappNotification({
      authorizerName: 'Carlos Almoxarife',
      employeeName: 'Marcos Souza',
      items: [{ name: 'Capacete com Aba', quantity: 1, remainingStock: 8, minStock: 2, unit: 'un' }],
      receiptImageUrl: 'https://xyz.supabase.co/storage/v1/object/public/epi-requisitions/recibo_456.jpg',
    })

    expect(res.success).toBe(true)
    expect(res.queued).toBe(true)
    expect(queuedMedia).toHaveLength(1)
    expect(queuedMedia[0].imageUrl).toBe('https://xyz.supabase.co/storage/v1/object/public/epi-requisitions/recibo_456.jpg')
    // Não deve ter enviado link de comprovante por texto
    expect(sentTexts).toHaveLength(0)
  }, 15000)

  it('não deve enviar quando alertas de requisição estiverem desativados', async () => {
    vi.spyOn(settingsMod, 'getWhatsappSettings').mockResolvedValue({
      url: 'https://api.w-api.app/v1',
      token: 'tok_1',
      requisitionAlerts: { enabled: false },
    } as any)

    const res = await sendEpiRequisitionWhatsappNotification({
      authorizerName: 'Carlos',
      employeeName: 'Marcos',
      items: [{ name: 'Óculos de Proteção', quantity: 1 }],
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('desativado')
    expect(sentMedia).toHaveLength(0)
    expect(sentTexts).toHaveLength(0)
  })
})
