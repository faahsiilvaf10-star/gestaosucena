import { describe, it, expect } from 'vitest'
import {
  CARGOS_MATRIZ,
  ehPersonalizada,
  getMesKey,
  getMesNome,
  criarEstadoInicial,
  getMetricasCargo,
  getMetricasGerais,
  getChaveAtribuidoMatriz,
  mesclarAtividadesAtribuido,
  getDetalhesAtribuidos,
  getMetricasCargoComAtribuidos,
  FORMS_URL_MATRIZ,
  getMasterConfigKey,
  type AtividadeMatriz,
} from './matrizResponsabilidadesData'

describe('Matriz de Responsabilidades - Regras e Definições', () => {
  it('contém exatamente os 6 cargos obrigatórios', () => {
    expect(CARGOS_MATRIZ).toHaveLength(6)
    const nomes = CARGOS_MATRIZ.map((c) => c.nome)
    expect(nomes).toEqual([
      'Preposto',
      'Encarregado Geral',
      'Encarregado I',
      'Encarregado II',
      'Téc. Segurança I',
      'Téc. Segurança II',
    ])
  })

  it('possui 28 atividades padrão somadas nos 6 cargos', () => {
    const totalAtiv = CARGOS_MATRIZ.reduce((acc, c) => acc + c.atividades.length, 0)
    expect(totalAtiv).toBe(28)
    // 28 * 3 marcações = 84 marcações possíveis
    expect(totalAtiv * 3).toBe(84)
  })

  it('identifica a 7ª atividade como personalizada apenas para os Técnicos de Segurança I e II', () => {
    expect(ehPersonalizada('tec-1', 6)).toBe(true)
    expect(ehPersonalizada('tec-2', 6)).toBe(true)
    expect(ehPersonalizada('tec-1', 0)).toBe(false)
    expect(ehPersonalizada('preposto', 0)).toBe(false)
    expect(ehPersonalizada('enc-geral', 2)).toBe(false)
  })

  it('cria estado inicial zerado para um novo mês', () => {
    const estado = criarEstadoInicial()
    expect(Object.keys(estado)).toHaveLength(6)

    for (const c of CARGOS_MATRIZ) {
      const ativs = estado[c.id]
      expect(ativs).toHaveLength(c.atividades.length)
      for (const a of ativs) {
        expect(a.marks).toBe(0)
      }
    }
  })

  it('calcula métricas de um cargo com regra de 3 bolinhas', () => {
    const cargo = CARGOS_MATRIZ[0] // Preposto (5 atividades, 15 marcas max)
    const ativs: AtividadeMatriz[] = [
      { nome: 'Ativ 1', marks: 3 }, // Concluída (3/3)
      { nome: 'Ativ 2', marks: 2 }, // Em andamento (2/3)
      { nome: 'Ativ 3', marks: 1 }, // Em andamento (1/3)
      { nome: 'Ativ 4', marks: 0 }, // Pendente (0/3)
      { nome: 'Ativ 5', marks: 3 }, // Concluída (3/3)
    ]

    const metricas = getMetricasCargo(cargo, ativs)
    expect(metricas.totalAtividades).toBe(5)
    expect(metricas.totalMarcacoesPossiveis).toBe(15)
    expect(metricas.marcacoesFeitas).toBe(9) // 3 + 2 + 1 + 0 + 3 = 9
    expect(metricas.concluidas).toBe(2) // Apenas as com marks >= 3
    expect(metricas.porcentagem).toBe(60) // (9 / 15) * 100 = 60%
    expect(metricas.isConcluidoTotal).toBe(false)
  })

  it('considera cargo 100% somente se todas as atividades forem concluídas (3/3)', () => {
    const cargo = CARGOS_MATRIZ[1] // Encarregado Geral (3 atividades, 9 marcas)
    const ativs: AtividadeMatriz[] = [
      { nome: 'Ativ 1', marks: 3 },
      { nome: 'Ativ 2', marks: 3 },
      { nome: 'Ativ 3', marks: 3 },
    ]

    const metricas = getMetricasCargo(cargo, ativs)
    expect(metricas.concluidas).toBe(3)
    expect(metricas.porcentagem).toBe(100)
    expect(metricas.isConcluidoTotal).toBe(true)
  })

  it('calcula totais gerais somando todos os 6 cargos', () => {
    const estado = criarEstadoInicial()
    // Preposto conclui 100% (meta total = 10)
    estado['preposto'] = estado['preposto'].map((a) => ({ ...a, marks: a.total ?? 3 }))

    const gerais = getMetricasGerais(estado)
    expect(gerais.totalCargos).toBe(6)
    expect(gerais.cargosConcluidos).toBe(1)
    expect(gerais.cargosPendentes).toBe(5)
    expect(gerais.ativTotal).toBe(28)
    expect(gerais.marcTotal).toBe(10) // Preposto com 10 marcas concluídas
    expect(gerais.marcMax).toBe(83)
    expect(gerais.pctGeral).toBe(Math.round((10 / 83) * 100))
  })

  it('Técnico de Segurança possui mínimo do mês de 23 marcações conforme tabela oficial', () => {
    const tec1 = CARGOS_MATRIZ.find((c) => c.id === 'tec-1')
    expect(tec1?.total).toBe(23)
    const estado = criarEstadoInicial()
    const ativsTec = estado['tec-1']
    const somaMetas = ativsTec.reduce((acc, a) => acc + (a.total ?? 3), 0)
    expect(somaMetas).toBe(23)
    // Evento sem lesão/condição de risco possui meta 12
    const evento = ativsTec.find((a) => a.nome.includes('Evento sem lesão') && !a.nome.includes('ALTO RISCO'))
    expect(evento?.total).toBe(12)
  })

  it('possui a URL real do Microsoft Forms', () => {
    expect(FORMS_URL_MATRIZ).toContain('https://forms.cloud.microsoft/Pages/ResponsePage.aspx')
    expect(FORMS_URL_MATRIZ).toContain('id=kYkdvChKUkWrwaznrhCCdO-80STG5SxAvb9Y_fx1cCNUQjVWRVRNSlE0Q08xNFhVNlFDSEFVTUJFNy4u')
  })

  it('gera chave de mês no formato YYYY-MM', () => {
    const d = new Date(2026, 9, 15) // Outubro 2026
    expect(getMesKey(d)).toBe('2026-10')
    expect(getMesNome(d)).toBe('Outubro')
  })

  it('suporta duplicação de matriz e cálculo de métricas com cargos customizados', () => {
    const cargoBase = CARGOS_MATRIZ[0]
    const cargoDuplicado = {
      ...cargoBase,
      id: 'preposto_duplicado_' + Date.now(),
      nome: 'Líder de Frente (Duplicado)',
      icone: '🏗️',
      cor: '#eab308',
      custom: true,
    }

    const listaComDuplicado = [...CARGOS_MATRIZ, cargoDuplicado]
    const estado = criarEstadoInicial()
    estado[cargoDuplicado.id] = cargoDuplicado.atividades.map((n) => ({ nome: n, marks: 1 }))

    const metricas = getMetricasGerais(estado, listaComDuplicado)
    expect(metricas.totalCargos).toBe(7)
    expect(metricas.ativTotal).toBe(28 + cargoDuplicado.atividades.length)
    expect(metricas.marcTotal).toBe(cargoDuplicado.atividades.length * 1)
  })
  it('suporta quantidade dinâmica de caixinhas para marcar como concluído por atividade', () => {
    const cargo = CARGOS_MATRIZ[1] // Encarregado Geral (3 atividades padrão)
    // Customiza a primeira atividade para ter 5 caixinhas, segunda com 2 e terceira com 3 (padrão)
    const ativs = [
      { nome: 'Atividade 1', marks: 5, total: 5 }, // concluída (5/5)
      { nome: 'Atividade 2', marks: 1, total: 2 }, // em andamento (1/2)
      { nome: 'Atividade 3', marks: 0, total: 3 }, // pendente (0/3)
    ]

    const m = getMetricasCargo(cargo, ativs)
    expect(m.totalAtividades).toBe(3)
    expect(m.totalMarcacoesPossiveis).toBe(5 + 2 + 3) // 10 marcações possíveis no total
    expect(m.marcacoesFeitas).toBe(5 + 1 + 0) // 6 feitas
    expect(m.concluidas).toBe(1) // Apenas a Atividade 1
    expect(m.porcentagem).toBe(60) // 6 / 10 = 60%
    expect(m.isConcluidoTotal).toBe(false)
  })
  it('atribuídos do mesmo cargo preenchem individualmente (marcações separadas)', () => {
    const cargo = CARGOS_MATRIZ[1] // Encarregado Geral (3 atividades, total 9)
    const template: AtividadeMatriz[] = cargo.atividades.map((nome) => ({ nome, marks: 0, total: 3 }))
    const porAtribuido: Record<string, AtividadeMatriz[]> = {
      [getChaveAtribuidoMatriz(cargo.id, 'ANA SOUZA')]: [
        { nome: 'Ativ A', marks: 3, total: 3 },
        { nome: 'Ativ B', marks: 3, total: 3 },
        { nome: 'Ativ C', marks: 3, total: 3 },
      ],
      // BRUNO LIMA ainda não começou: sem registro individual
    }
    const atribuidos = [{ nome: 'ANA SOUZA' }, { nome: 'BRUNO LIMA' }]

    const detalhes = getDetalhesAtribuidos(cargo, template, atribuidos, porAtribuido)
    expect(detalhes).toHaveLength(2)
    expect(detalhes[0].metricas.porcentagem).toBe(100)
    expect(detalhes[0].metricas.isConcluidoTotal).toBe(true)
    expect(detalhes[1].metricas.porcentagem).toBe(0)
    expect(detalhes[1].metricas.marcacoesFeitas).toBe(0)

    const agregado = getMetricasCargoComAtribuidos(cargo, template, atribuidos, porAtribuido)
    expect(agregado.totalAtividades).toBe(6) // 3 atividades × 2 atribuídos
    expect(agregado.totalMarcacoesPossiveis).toBe(18)
    expect(agregado.marcacoesFeitas).toBe(9) // só a ANA marcou
    expect(agregado.porcentagem).toBe(50)
    expect(agregado.isConcluidoTotal).toBe(false) // cargo só fecha 100% com todos os atribuídos
  })

  it('mescla lista-mãe com progresso individual sem perder marcações', () => {
    const template: AtividadeMatriz[] = [
      { nome: 'Atividade renomeada', marks: 0, total: 5 },
      { nome: 'Ativ 2', marks: 2, total: 2 },
    ]
    const pessoal: AtividadeMatriz[] = [
      { nome: 'Atividade antiga', marks: 9, total: 3 }, // marks limitados ao novo total (5)
      { nome: 'Ativ 2', marks: 1, total: 3 },
    ]
    const merged = mesclarAtividadesAtribuido(template, pessoal)
    expect(merged[0]).toEqual({ nome: 'Atividade renomeada', marks: 5, total: 5, pers: undefined })
    expect(merged[1].marks).toBe(1)
  })

  it('sem atribuídos, métricas do cargo mantêm o modo legado compartilhado', () => {
    const cargo = CARGOS_MATRIZ[1]
    const template: AtividadeMatriz[] = cargo.atividades.map((nome) => ({ nome, marks: 3, total: 3 }))
    const m = getMetricasCargoComAtribuidos(cargo, template, [], {})
    expect(m.detalhes).toEqual([])
    expect(m.porcentagem).toBe(100)
    expect(m.isConcluidoTotal).toBe(true)
  })

  it('gera chave de master config permanente da equipe', () => {
    expect(getMasterConfigKey('barcarena')).toBe('matriz_master_config_barcarena')
    expect(getMasterConfigKey('belem')).toBe('matriz_master_config_belem')
  })

  it('não define ícones nos cargos padrão da matriz', () => {
    for (const c of CARGOS_MATRIZ) {
      expect(c.icone).toBeUndefined()
    }
  })
})
