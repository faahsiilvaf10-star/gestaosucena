import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  fmtDataBr,
  notificarVistoriaEquipamento20Dias,
  notificarVistoriaEquipamento1Dia,
} from './equipamentosVistoriaWhatsapp'
import { invalidateGlobalSetting } from './globalSettings'

const WHATSAPP_OK = {
  url: 'https://api.whatsapp.test',
  token: 'secret-token',
  instanceId: 'inst1',
  groupId: 'default-group@g.us',
  vistoriasEquipamentos: {
    enabled_20_dias: true,
    enabled_1_dia: true,
    specificGroupId: '120363408136247156@g.us',
  },
  messageTemplates: {},
} as any

vi.mock('./settings', () => ({
  getWhatsappSettings: vi.fn(),
}))

vi.mock('./whatsapp-api', () => ({
  sendWhatsappTextOnServer: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'eq_equipments') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: (globalThis as any).__eqRow ?? null, error: null }),
            }),
          }),
        }
      }
      if (table === 'global_settings') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { value: (globalThis as any).__mobMap ?? {} },
                error: null,
              }),
            }),
          }),
        }
      }
      return { insert: vi.fn().mockResolvedValue({ error: null }) }
    },
  },
}))

import { getWhatsappSettings } from './settings'
import { sendWhatsappTextOnServer } from './whatsapp-api'

describe('equipamentosVistoriaWhatsapp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invalidateGlobalSetting()
    ;(globalThis as any).__eqRow = null
    ;(globalThis as any).__mobMap = {}
  })

  it('fmtDataBr deve formatar datas YYYY-MM-DD para DD/MM/YYYY', () => {
    expect(fmtDataBr('2026-11-05')).toBe('05/11/2026')
    expect(fmtDataBr(null)).toBe('-')
    expect(fmtDataBr('')).toBe('-')
  })

  it('notificarVistoriaEquipamento1Dia deve disparar mensagem com modelo customizado', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue({
      url: 'https://api.whatsapp.test',
      token: 'secret-token',
      instanceId: 'inst1',
      groupId: 'default-group@g.us',
      vistoriasEquipamentos: {
        enabled_20_dias: true,
        enabled_1_dia: true,
        specificGroupId: '120363408136247156@g.us',
      },
      messageTemplates: {
        vistoriaEquipamentoVencendo1Dia:
          '🚨 Vence amanhã: {equipamento} - {tipo_vistoria} em {data_vencimento}',
      },
    } as any)

    const enviado = await notificarVistoriaEquipamento1Dia({
      eqName: 'Caminhão Pipa',
      plateTag: 'ABC-1234',
      docType: 'Laudo Mecânico',
      expiryDate: '2026-11-02',
      daysRemaining: 1,
    })

    expect(enviado).toBe(true)
    expect(sendWhatsappTextOnServer).toHaveBeenCalledWith({
      data: {
        url: 'https://api.whatsapp.test',
        token: 'secret-token',
        instanceId: 'inst1',
        phone: '120363408136247156@g.us',
        text: '🚨 Vence amanhã: Caminhão Pipa - Laudo Mecânico em 02/11/2026',
      },
    })
  })

  it('notificarVistoriaEquipamento1Dia deve abortar se enabled_1_dia for false', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue({
      url: 'https://api.whatsapp.test',
      token: 'secret-token',
      instanceId: 'inst1',
      groupId: 'default-group@g.us',
      vistoriasEquipamentos: {
        enabled_20_dias: true,
        enabled_1_dia: false,
        specificGroupId: '120363408136247156@g.us',
      },
    } as any)

    const enviado = await notificarVistoriaEquipamento1Dia({
      eqName: 'Caminhão Pipa',
      plateTag: 'ABC-1234',
      docType: 'Laudo Mecânico',
      expiryDate: '2026-11-02',
      daysRemaining: 1,
    })

    expect(enviado).toBe(false)
    expect(sendWhatsappTextOnServer).not.toHaveBeenCalled()
  })

  it('notificarVistoriaEquipamento20Dias deve exibir a quantidade real de dias restantes no título', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue({
      url: 'https://api.whatsapp.test',
      token: 'secret-token',
      instanceId: 'inst1',
      groupId: 'default-group@g.us',
      vistoriasEquipamentos: {
        enabled_20_dias: true,
        enabled_1_dia: true,
        specificGroupId: '120363408136247156@g.us',
      },
      messageTemplates: {},
    } as any)

    const enviado = await notificarVistoriaEquipamento20Dias({
      eqName: 'CP 02',
      plateTag: 'RQN2D45',
      docType: 'Tacógrafo / ART',
      expiryDate: '2026-12-17',
      daysRemaining: 19,
    })

    expect(enviado).toBe(true)
    expect(sendWhatsappTextOnServer).toHaveBeenCalledWith({
      data: {
        url: 'https://api.whatsapp.test',
        token: 'secret-token',
        instanceId: 'inst1',
        phone: '120363408136247156@g.us',
        text: expect.stringContaining('*AVISO: VISTORIA DE EQUIPAMENTO VENCENDO EM 19 DIAS*'),
      },
    })
  })

  it('notificarVistoriaEquipamento20Dias deve corrigir template legado com "VENCENDO EM 20 DIAS" fixo para os dias reais', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue({
      url: 'https://api.whatsapp.test',
      token: 'secret-token',
      instanceId: 'inst1',
      groupId: 'default-group@g.us',
      vistoriasEquipamentos: {
        enabled_20_dias: true,
        enabled_1_dia: true,
        specificGroupId: '120363408136247156@g.us',
      },
      messageTemplates: {
        vistoriaEquipamentoVencendo20Dias:
          '⏳ *AVISO: VISTORIA DE EQUIPAMENTO VENCENDO EM 20 DIAS* ⏳\n\nFaltam {dias_restantes} dia(s)!',
      },
    } as any)

    const enviado = await notificarVistoriaEquipamento20Dias({
      eqName: 'CP 02',
      plateTag: 'RQN2D45',
      docType: 'Tacógrafo / ART',
      expiryDate: '2026-12-17',
      daysRemaining: 19,
    })

    expect(enviado).toBe(true)
    expect(sendWhatsappTextOnServer).toHaveBeenCalledWith({
      data: {
        url: 'https://api.whatsapp.test',
        token: 'secret-token',
        instanceId: 'inst1',
        phone: '120363408136247156@g.us',
        text: '⏳ *AVISO: VISTORIA DE EQUIPAMENTO VENCENDO EM 19 DIAS* ⏳\n\nFaltam 19 dia(s)!',
      },
    })
  })

  it('não envia nada no grupo para equipamento desmobilizado (status Desmobilizado)', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue(WHATSAPP_OK)
    ;(globalThis as any).__eqRow = {
      id: 'eq-cp04',
      status: 'Desmobilizado',
      last_exit_reason: 'demobilized',
    }

    const enviado20 = await notificarVistoriaEquipamento20Dias({
      eqName: 'CP 04',
      plateTag: 'SKR6B90',
      docType: 'Laudo Mecânico',
      expiryDate: '2026-11-27',
      daysRemaining: 20,
      equipmentId: 'eq-cp04',
    })
    const enviado1 = await notificarVistoriaEquipamento1Dia({
      eqName: 'CP 04',
      plateTag: 'SKR6B90',
      docType: 'Laudo Mecânico',
      expiryDate: '2026-11-27',
      daysRemaining: 1,
      equipmentId: 'eq-cp04',
    })

    expect(enviado20).toBe(false)
    expect(enviado1).toBe(false)
    expect(sendWhatsappTextOnServer).not.toHaveBeenCalled()
  })

  it('não envia nada no grupo quando só o mapa de mobilização marca desmobilizado', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue(WHATSAPP_OK)
    ;(globalThis as any).__eqRow = {
      id: 'eq-cp04',
      status: 'Operando',
      last_exit_reason: null,
    }
    ;(globalThis as any).__mobMap = {
      'eq-cp04': { equipment_id: 'eq-cp04', demobilized_at: '2026-12-11T15:46:00.000Z' },
    }

    const enviado = await notificarVistoriaEquipamento1Dia({
      eqName: 'CP 04',
      plateTag: 'SKR6B90',
      docType: 'Laudo de Opacidade',
      expiryDate: '2026-12-15',
      daysRemaining: 1,
      equipmentId: 'eq-cp04',
    })

    expect(enviado).toBe(false)
    expect(sendWhatsappTextOnServer).not.toHaveBeenCalled()
  })

  it('equipamento ativo com equipmentId continua recebendo os alertas', async () => {
    vi.mocked(getWhatsappSettings).mockResolvedValue(WHATSAPP_OK)
    ;(globalThis as any).__eqRow = {
      id: 'eq-cp02',
      status: 'Operando',
      last_exit_reason: null,
    }

    const enviado = await notificarVistoriaEquipamento20Dias({
      eqName: 'CP 02',
      plateTag: 'RQN2D45',
      docType: 'Tacógrafo / ART',
      expiryDate: '2026-12-17',
      daysRemaining: 19,
      equipmentId: 'eq-cp02',
    })

    expect(enviado).toBe(true)
    expect(sendWhatsappTextOnServer).toHaveBeenCalledTimes(1)
  })
})

