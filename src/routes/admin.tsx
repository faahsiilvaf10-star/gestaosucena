import Shield from 'lucide-react/dist/esm/icons/shield.js';
import ShieldAlert from 'lucide-react/dist/esm/icons/shield-alert.js';
import Edit2 from 'lucide-react/dist/esm/icons/pen.js';
import Ban from 'lucide-react/dist/esm/icons/ban.js';
import Trash2 from 'lucide-react/dist/esm/icons/trash-2.js';
import CheckCircle2 from 'lucide-react/dist/esm/icons/circle-check.js';
import UserIcon from 'lucide-react/dist/esm/icons/user.js';
import Search from 'lucide-react/dist/esm/icons/search.js';
import AlertTriangle from 'lucide-react/dist/esm/icons/triangle-alert.js';
import ArrowLeft from 'lucide-react/dist/esm/icons/arrow-left.js';
import Users from 'lucide-react/dist/esm/icons/users.js';
import Lock from 'lucide-react/dist/esm/icons/lock.js';
import Unlock from 'lucide-react/dist/esm/icons/lock-open.js';
import Plus from 'lucide-react/dist/esm/icons/plus.js';
import X from 'lucide-react/dist/esm/icons/x.js';
import MessageCircle from 'lucide-react/dist/esm/icons/message-circle.js';
import Save from 'lucide-react/dist/esm/icons/save.js';
import Bell from 'lucide-react/dist/esm/icons/bell.js';
import Play from 'lucide-react/dist/esm/icons/play.js';
import Megaphone from 'lucide-react/dist/esm/icons/megaphone.js';
import Send from 'lucide-react/dist/esm/icons/send.js';
import Package from 'lucide-react/dist/esm/icons/package.js';
import UploadCloud from 'lucide-react/dist/esm/icons/cloud-upload.js';
import RefreshCw from 'lucide-react/dist/esm/icons/refresh-cw.js';
import MapPin from 'lucide-react/dist/esm/icons/map-pin.js';
import CheckCheck from 'lucide-react/dist/esm/icons/check-check.js';
import Building2 from 'lucide-react/dist/esm/icons/building-2.js';
import Mail from 'lucide-react/dist/esm/icons/mail.js';
import Copy from 'lucide-react/dist/esm/icons/copy.js';
import Smartphone from 'lucide-react/dist/esm/icons/smartphone.js';
import HardHat from 'lucide-react/dist/esm/icons/hard-hat.js';
import Palette from 'lucide-react/dist/esm/icons/palette.js';
import Wrench from 'lucide-react/dist/esm/icons/wrench.js';
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { supabase } from '../lib/supabase'
import { toast } from 'sonner'
import { isAdmin } from '../components/ui/VerifiedBadge'
import { useTheme } from '../contexts/ThemeContext'
import { getAvailableRoles, saveAvailableRoles } from '../lib/roles'
import { isRegistrationOpen, setRegistrationOpen, getWhatsappSettings, saveWhatsappSettings, WhatsappSettings, GlobalAppearanceSettings, getGlobalAppearanceSettings, saveGlobalAppearanceSettings } from '../lib/settings'
import { createServerFn } from '@tanstack/react-start'
import { getAllPermissions, saveAllPermissions, AllUsersPermissions, MODULES, AccessLevel } from '../lib/permissions'
import { AVAILABLE_ENVIRONMENTS, getUserEnvironmentAccess, saveUserEnvironmentAccess, UserEnvironmentAccessMap } from '../lib/environmentAccess'
import { ComunicadosAdmin } from '../components/admin/ComunicadosAdmin'
import { SafetyBannersAdminTab } from '../components/SafetyBannersAdminTab'
import { WhatsappGroupIdField } from '../components/admin/WhatsappGroupIdField'
import '../dashboard.css'

// Proxy no servidor para evitar problemas de CORS com a W-API
export const testWhatsappOnServer = createServerFn({ method: 'POST' })
  .validator((data: { endpoint: string, token: string, number: string, text: string }) => data)
  .handler(async ({ data }) => {
    // Payload amplo para cobrir possíveis padrões da W-API
    const payload = {
      number: data.number,
      phone: data.number,
      text: data.text,
      message: data.text
    }

    // Tenta primeiro o endpoint exato que foi passado
    let response = await fetch(data.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${data.token}`
      },
      body: JSON.stringify(payload)
    })

    // Se der 404 Cannot POST, pode ser que a API use 'messages' (plural) ou o usuário esqueceu o /v1
    if (response.status === 404) {
      const fallbackEndpoint = data.endpoint.includes('/message/') 
        ? data.endpoint.replace('/message/', '/messages/') 
        : data.endpoint.replace('/messages/', '/message/')
        
      response = await fetch(fallbackEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${data.token}`
        },
        body: JSON.stringify(payload)
      })
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => 'Erro desconhecido')
      throw new Error(`A API retornou um erro HTTP ${response.status}: ${errBody}`)
    }

    return await response.json()
  })

export const Route = createFileRoute('/admin')({
  component: AdminRoute,
})

type AdminUser = {
  id: string
  email: string
  name: string
  role: string
  avatar_url: string
  created_at: string
  last_sign_in_at: string
  banned_until: string | null
}

function AdminRoute() {
  const { isDark } = useTheme()
  const navigate = useNavigate()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [activeTab, setActiveTab] = useState<'users' | 'whatsapp' | 'ambientes' | 'permissions' | 'appearance' | 'comunicados' | 'banners'>('users')

  // Environment Access
  const [envAccessMap, setEnvAccessMap] = useState<UserEnvironmentAccessMap>({})
  const [savingEnvAccess, setSavingEnvAccess] = useState(false)
  const [selectedEnvForManagement, setSelectedEnvForManagement] = useState<string>('barcarena')
  const [envSearchTerm, setEnvSearchTerm] = useState('')
  const [editUserEnvAccess, setEditUserEnvAccess] = useState<string[]>([])
  const [usersDisplayLimit, setUsersDisplayLimit] = useState(9)

  const [permissions, setPermissions] = useState<AllUsersPermissions>({})
  const [savingPermissions, setSavingPermissions] = useState(false)

  // Appearance Settings
  const [appearance, setAppearance] = useState<GlobalAppearanceSettings>({ backgroundCss: '' })
  const [savingAppearance, setSavingAppearance] = useState(false)

  // WhatsApp Settings
  const [whatsappSettings, setWhatsappSettings] = useState<WhatsappSettings>({
    url: '',
    instanceId: '',
    token: '',
    groupId: '120363374999567363@g.us', // Grupo de Liderança / Geral
    interval: 30,
    ddsReminders: {
      enabled_0600: false,
      enabled_1600: false,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    requisitionAlerts: {
      enabled: false,
      specificGroupId: '120363406691114696@g.us' // Grupo de estoque
    },
    purchaseOrders: {
      enabled_group: false,
      enabled_individual: false,
      specificGroupId: '120363406691114696@g.us' // Grupo de estoque
    },
    asoVencendo: {
      enabled: false,
      specificGroupId: '120363374999567363@g.us', // Grupo de Liderança
      diasAntecipacao: 20
    },
    relatorioDiarioEquipamentos: {
      enabled: false,
      specificGroupId: '120363402703768386@g.us', // Grupo de Motoristas
      horaEnvio: '08:00'
    },
    estoqueMinimo: {
      enabled: false,
      specificGroupId: '120363406691114696@g.us' // Grupo de estoque
    },
    estoqueAlteracao: {
      enabled: false,
      specificGroupId: '120363406691114696@g.us' // Grupo de estoque
    },
    estoqueTransferencia: {
      enabled: true,
      specificGroupId: '120363406691114696@g.us' // Grupo de estoque
    },
    inspecaoCanteiro: {
      enabled_agendamento: true,
      enabled_dia_inspecao_0700: true,
      enabled_correcao_item: true,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    desviosSeguranca: {
      enabled: true,
      specificGroupId: '120363409913606942@g.us' // Grupo de Desvios
    },
    campanhasSeguranca: {
      enabled: true,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    matrizResponsabilidade: {
      enabled: true,
      enabled_dia_1: true,
      enabled_quinta_feira: true,
      specificGroupId: '120363374999567363@g.us' // Grupo de Liderança
    },
    analiseRisco: {
      enabled_5_dias: true,
      enabled_dia_vencimento: true,
      specificGroupId: '120363374999567363@g.us' // Grupo de Liderança
    },
    vistoriasEquipamentos: {
      enabled_20_dias: true,
      enabled_1_dia: true,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    viradaCorDoMes: {
      enabled: true,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    geradorManutencao: {
      enabled: true,
      specificGroupId: '120363408136247156@g.us', // Grupo de Avisos
      alertHours: 20
    },
    appMotoristaAlerts: {
      enabled: true,
      specificGroupId: '120363402703768386@g.us' // Grupo de Motoristas
    },
    equipamentosMovimentacao: {
      enabled: false,
      specificGroupId: '120363402703768386@g.us' // Grupo de Motoristas
    },
    cintasInspection: {
      enabled: false,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    reminders: {
      enabled: false,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    },
    attendanceAlerts: {
      enabled: false,
      specificGroupId: '120363408136247156@g.us' // Grupo de Avisos
    }
  })
  const [whatsappEnv, setWhatsappEnv] = useState<'barcarena' | 'hydro-civil'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('sucena_environment') as any) || 'barcarena'
    }
    return 'barcarena'
  })
  const [savingWhatsapp, setSavingWhatsapp] = useState(false)
  const [isWhatsappLocked, setIsWhatsappLocked] = useState(true)
  const [unlockCodeModal, setUnlockCodeModal] = useState(false)
  const [unlockCodeInput, setUnlockCodeInput] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<keyof NonNullable<WhatsappSettings['messageTemplates']>>('ddsHoje')

  // Test API Modal
  const [testApiModal, setTestApiModal] = useState(false)


  const [testNumber, setTestNumber] = useState('')
  const [isTestingApi, setIsTestingApi] = useState(false)

  // Edit Modal
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [editName, setEditName] = useState('')
  const [editRole, setEditRole] = useState('')
  const [editPassword, setEditPassword] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [resettingPassword, setResettingPassword] = useState(false)
  const [sendingResetEmail, setSendingResetEmail] = useState(false)
  const [generatedTempPassword, setGeneratedTempPassword] = useState<string | null>(null)
  const [copiedTempPassword, setCopiedTempPassword] = useState(false)

  // Roles Management
  const [availableRoles, setAvailableRoles] = useState<string[]>([])
  const [newRole, setNewRole] = useState('')
  const [savingRoles, setSavingRoles] = useState(false)

  // Registration Settings
  const [registrationOpen, setRegistrationOpenState] = useState(true)
  const [savingRegistration, setSavingRegistration] = useState(false)

  // Modals for Confirmation
  const [removeRoleModal, setRemoveRoleModal] = useState<string | null>(null)
  const [blockUserModal, setBlockUserModal] = useState<AdminUser | null>(null)
  const [blockDays, setBlockDays] = useState(30)
  const [blockReason, setBlockReason] = useState('')
  const [blockPermanent, setBlockPermanent] = useState(false)
  const [deleteUserModal, setDeleteUserModal] = useState<AdminUser | null>(null)
  const [deleteEmailInput, setDeleteEmailInput] = useState('')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  // Trava scroll de fundo se qualquer modal administrativo estiver ativo
  const isAnyAdminModalActive = Boolean(
    unlockCodeModal ||
    editingUser ||
    removeRoleModal ||
    blockUserModal ||
    deleteUserModal ||
    testApiModal
  )

  useEffect(() => {
    if (!isAnyAdminModalActive) return
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = originalOverflow
    }
  }, [isAnyAdminModalActive])

  useEffect(() => {
    checkAdminAndLoad()
  }, [])

  async function checkAdminAndLoad() {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        navigate({ to: '/' })
        return
      }

      setCurrentUserId(user.id)

      const role = user.user_metadata?.role || ''
      const name = user.user_metadata?.full_name || ''
      
      if (!isAdmin(name, role)) {
        navigate({ to: '/' })
        return
      }

      loadUsers()
    } catch (err) {
      console.error(err)
      navigate({ to: '/' })
    }
  }

  const loadWhatsappForEnv = async (targetEnv: 'barcarena' | 'hydro-civil') => {
    try {
      const waSettings = await getWhatsappSettings(targetEnv)
      const isCivil = targetEnv === 'hydro-civil'
      setWhatsappSettings(prev => ({
        ...prev,
        ...waSettings,
        groupId: waSettings.groupId || (isCivil ? '' : '120363374999567363@g.us'),
        ddsReminders: {
          ...waSettings.ddsReminders,
          specificGroupId: waSettings.ddsReminders?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        requisitionAlerts: {
          ...waSettings.requisitionAlerts,
          specificGroupId: waSettings.requisitionAlerts?.specificGroupId || (isCivil ? '' : '120363406691114696@g.us')
        },
        purchaseOrders: {
          ...waSettings.purchaseOrders,
          specificGroupId: waSettings.purchaseOrders?.specificGroupId || (isCivil ? '' : '120363406691114696@g.us')
        },
        asoVencendo: {
          ...waSettings.asoVencendo,
          specificGroupId: waSettings.asoVencendo?.specificGroupId || (isCivil ? '' : '120363374999567363@g.us')
        },
        relatorioDiarioEquipamentos: {
          ...waSettings.relatorioDiarioEquipamentos,
          specificGroupId: waSettings.relatorioDiarioEquipamentos?.specificGroupId || (isCivil ? '' : '120363402703768386@g.us')
        },
        estoqueMinimo: {
          ...waSettings.estoqueMinimo,
          specificGroupId: waSettings.estoqueMinimo?.specificGroupId || (isCivil ? '' : '120363406691114696@g.us')
        },
        estoqueAlteracao: {
          ...waSettings.estoqueAlteracao,
          specificGroupId: waSettings.estoqueAlteracao?.specificGroupId || (isCivil ? '' : '120363406691114696@g.us')
        },
        estoqueTransferencia: {
          ...waSettings.estoqueTransferencia,
          specificGroupId: waSettings.estoqueTransferencia?.specificGroupId || (isCivil ? '' : '120363406691114696@g.us')
        },
        inspecaoCanteiro: {
          ...waSettings.inspecaoCanteiro,
          specificGroupId: waSettings.inspecaoCanteiro?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        desviosSeguranca: {
          ...waSettings.desviosSeguranca,
          specificGroupId: waSettings.desviosSeguranca?.specificGroupId || (isCivil ? '' : '120363409913606942@g.us')
        },
        campanhasSeguranca: {
          ...waSettings.campanhasSeguranca,
          specificGroupId: waSettings.campanhasSeguranca?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        matrizResponsabilidade: {
          ...waSettings.matrizResponsabilidade,
          specificGroupId: waSettings.matrizResponsabilidade?.specificGroupId || (isCivil ? '' : '120363374999567363@g.us')
        },
        analiseRisco: {
          ...waSettings.analiseRisco,
          specificGroupId: waSettings.analiseRisco?.specificGroupId || (isCivil ? '' : '120363374999567363@g.us')
        },
        vistoriasEquipamentos: {
          ...waSettings.vistoriasEquipamentos,
          enabled_20_dias: waSettings.vistoriasEquipamentos?.enabled_20_dias ?? true,
          enabled_1_dia: waSettings.vistoriasEquipamentos?.enabled_1_dia ?? true,
          specificGroupId: waSettings.vistoriasEquipamentos?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        viradaCorDoMes: {
          ...waSettings.viradaCorDoMes,
          specificGroupId: waSettings.viradaCorDoMes?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        geradorManutencao: {
          ...waSettings.geradorManutencao,
          enabled: waSettings.geradorManutencao?.enabled ?? true,
          alertHours: waSettings.geradorManutencao?.alertHours ?? 20,
          specificGroupId: waSettings.geradorManutencao?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        appMotoristaAlerts: {
          ...waSettings.appMotoristaAlerts,
          specificGroupId: waSettings.appMotoristaAlerts?.specificGroupId || (isCivil ? '' : '120363402703768386@g.us')
        },
        equipamentosMovimentacao: {
          ...waSettings.equipamentosMovimentacao,
          specificGroupId: waSettings.equipamentosMovimentacao?.specificGroupId || (isCivil ? '' : '120363402703768386@g.us')
        },
        cintasInspection: {
          ...waSettings.cintasInspection,
          specificGroupId: waSettings.cintasInspection?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        reminders: {
          ...waSettings.reminders,
          specificGroupId: waSettings.reminders?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        },
        attendanceAlerts: {
          ...waSettings.attendanceAlerts,
          specificGroupId: waSettings.attendanceAlerts?.specificGroupId || (isCivil ? '' : '120363408136247156@g.us')
        }
      }))
      if (!waSettings.url && !waSettings.instanceId) {
        setIsWhatsappLocked(false)
      } else {
        setIsWhatsappLocked(true)
      }
    } catch (e) {
      console.error("Erro ao carregar configurações do whatsapp", e)
    }
  }

  async function loadUsers() {
    setLoading(true)
    setError('')
    try {
      const { data, error: rpcError } = await supabase.rpc('admin_list_users')
      if (rpcError) throw rpcError
      
      setUsers(data || [])
    } catch (err: any) {
      console.error(err)
      setError(err.message || 'Erro ao carregar usuários. Verifique se você rodou o script SQL no Supabase.')
    } finally {
      setLoading(false)
    }

    try {
      const isOpen = await isRegistrationOpen()
      setRegistrationOpenState(isOpen)
    } catch (e) {
      console.error(e)
    }

    try {
      const roles = await getAvailableRoles()
      setAvailableRoles(roles)
    } catch (e) {
      console.error("Erro ao carregar cargos", e)
    }

    await loadWhatsappForEnv(whatsappEnv)

    try {
      const perms = await getAllPermissions()
      setPermissions(perms)
    } catch (e) {
      console.error("Erro ao carregar permissoes", e)
    }

    try {
      const appSets = await getGlobalAppearanceSettings()
      setAppearance(appSets)
    } catch (e) {
      console.error("Erro ao carregar aparência", e)
    }

    try {
      const envMap = await getUserEnvironmentAccess()
      setEnvAccessMap(envMap)
    } catch (e) {
      console.error("Erro ao carregar acessos de ambiente", e)
    }
  }

  const handleToggleUserEnvAccess = async (userId: string, envId: string) => {
    const currentList = envAccessMap[userId] !== undefined ? envAccessMap[userId] : ['barcarena']
    const hasAccess = currentList.includes(envId)
    const newList = hasAccess 
      ? currentList.filter(id => id !== envId) 
      : [...currentList, envId]
    const updatedMap = {
      ...envAccessMap,
      [userId]: newList
    }
    setEnvAccessMap(updatedMap)

    try {
      const success = await saveUserEnvironmentAccess(updatedMap)
      if (success) {
        toast.success(hasAccess ? 'Acesso revogado com sucesso!' : 'Acesso liberado com sucesso!')
      } else {
        toast.error('Erro ao sincronizar com o banco de dados.')
      }
    } catch (err: any) {
      toast.error('Erro ao salvar: ' + (err.message || 'Falha'))
    }
  }

  const handleSelectAllForEnv = async (envId: string) => {
    const updated = { ...envAccessMap }
    users.forEach(u => {
      const currentList = updated[u.id] !== undefined ? updated[u.id] : ['barcarena']
      if (!currentList.includes(envId)) {
        updated[u.id] = [...currentList, envId]
      }
    })
    setEnvAccessMap(updated)
    try {
      const success = await saveUserEnvironmentAccess(updated)
      if (success) {
        toast.success('Todos os usuários foram liberados para este ambiente!')
      } else {
        toast.error('Erro ao salvar permissões.')
      }
    } catch (err: any) {
      toast.error('Erro ao salvar: ' + (err.message || 'Falha'))
    }
  }

  const handleDeselectAllForEnv = async (envId: string) => {
    const updated = { ...envAccessMap }
    users.forEach(u => {
      const currentList = updated[u.id] !== undefined ? updated[u.id] : ['barcarena']
      updated[u.id] = currentList.filter(id => id !== envId)
    })
    setEnvAccessMap(updated)
    try {
      const success = await saveUserEnvironmentAccess(updated)
      if (success) {
        toast.success('Todos os usuários foram bloqueados neste ambiente!')
      } else {
        toast.error('Erro ao salvar permissões.')
      }
    } catch (err: any) {
      toast.error('Erro ao salvar: ' + (err.message || 'Falha'))
    }
  }

  const handleSaveAllEnvAccess = async () => {
    setSavingEnvAccess(true)
    try {
      const success = await saveUserEnvironmentAccess(envAccessMap)
      if (success) {
        toast.success('Permissões de acesso aos ambientes salvas com sucesso!')
      } else {
        toast.error('Erro ao salvar permissões de ambiente.')
      }
    } catch (err: any) {
      toast.error('Erro: ' + (err.message || 'Falha ao salvar'))
    } finally {
      setSavingEnvAccess(false)
    }
  }

  const executeToggleBlock = async (days?: number, reason?: string, permanent?: boolean) => {
    if (!blockUserModal) return
    const isBlocked = !!blockUserModal.banned_until

    try {
      // Se está desbloqueando, apenas desbloqueia
      if (isBlocked) {
        const { error: rpcError } = await supabase.rpc('admin_toggle_block_user', {
          target_user_id: blockUserModal.id,
          should_block: false
        })
        if (rpcError) throw rpcError
        toast.success('Usuário desbloqueado com sucesso!')
      } else {
        // Bloquear com duração e motivo
        const blockedUntil = permanent
          ? new Date('2099-12-31')
          : new Date(Date.now() + (days || 30) * 24 * 60 * 60 * 1000)

        const { error: rpcError } = await supabase.rpc('admin_block_user_with_reason', {
          target_user_id: blockUserModal.id,
          blocked_until: blockedUntil.toISOString(),
          block_reason: reason || 'Bloqueio administrativo'
        })
        if (rpcError) throw rpcError
        toast.success(permanent ? 'Usuário bloqueado permanentemente!' : `Usuário bloqueado por ${days} dia(s)!`)
      }

      loadUsers()
    } catch (err: any) {
      toast.error('Erro ao alterar status: ' + err.message)
    } finally {
      setBlockUserModal(null)
      setBlockDays(30)
      setBlockReason('')
      setBlockPermanent(false)
    }
  }

  const executeDelete = async () => {
    if (!deleteUserModal) return
    if (deleteEmailInput !== deleteUserModal.email) {
      toast.error('Email incorreto. Exclusão cancelada.')
      return
    }

    try {
      const { error: rpcError } = await supabase.rpc('admin_delete_user', {
        target_user_id: deleteUserModal.id
      })
      if (rpcError) throw rpcError
      
      toast.success('Usuário excluído permanentemente.')
      loadUsers()
    } catch (err: any) {
      toast.error('Erro ao excluir: ' + err.message)
    } finally {
      setDeleteUserModal(null)
      setDeleteEmailInput('')
    }
  }

  const handleSaveEdit = async () => {
    if (!editingUser) return
    setSavingEdit(true)
    try {
      // 1. Atualizar Nome e Cargo
      const { error: rpcError } = await supabase.rpc('admin_edit_user', {
        target_user_id: editingUser.id,
        new_name: editName,
        new_role: editRole
      })
      if (rpcError) throw rpcError
      
      // 2. Se informou nova senha, atualizar
      if (editPassword.trim()) {
        const { error: pwdError } = await supabase.rpc('admin_change_user_password', {
          target_user_id: editingUser.id,
          new_password: editPassword.trim()
        })
        if (pwdError) throw pwdError
      }
      
      // 3. Atualizar permissões de ambiente deste usuário
      const updatedEnvMap = {
        ...envAccessMap,
        [editingUser.id]: editUserEnvAccess
      }
      setEnvAccessMap(updatedEnvMap)
      await saveUserEnvironmentAccess(updatedEnvMap)

      toast.success('Usuário editado com sucesso.')
      setEditingUser(null)
      loadUsers()
    } catch (err: any) {
      toast.error('Erro ao salvar: ' + err.message)
    } finally {
      setSavingEdit(false)
    }
  }

  const filteredUsers = users.filter(u => 
    u.id !== currentUserId && (
      u.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
      u.email?.toLowerCase().includes(searchTerm.toLowerCase())
    )
  )

  const handleAddRole = async () => {
    const trimmed = newRole.trim()
    if (!trimmed) return
    if (availableRoles.includes(trimmed)) {
      toast.error("Este cargo já existe.")
      return
    }

    setSavingRoles(true)
    const newRoles = [...availableRoles, trimmed]
    const success = await saveAvailableRoles(newRoles)
    if (success) {
      setAvailableRoles(newRoles)
      setNewRole('')
      toast.success("Cargo adicionado.")
    } else {
      toast.error("Erro ao salvar o cargo.")
    }
    setSavingRoles(false)
  }

  const executeRemoveRole = async () => {
    if (!removeRoleModal) return
    
    setSavingRoles(true)
    const newRoles = availableRoles.filter(r => r !== removeRoleModal)
    const success = await saveAvailableRoles(newRoles)
    if (success) {
      setAvailableRoles(newRoles)
      toast.success("Cargo removido.")
    } else {
      toast.error("Erro ao remover o cargo.")
    }
    setSavingRoles(false)
    setRemoveRoleModal(null)
  }

  const handleToggleRegistration = async () => {
    setSavingRegistration(true)
    const newStatus = !registrationOpen
    const success = await setRegistrationOpen(newStatus)
    if (success) {
      setRegistrationOpenState(newStatus)
      toast.success(newStatus ? 'Formulário de cadastro liberado.' : 'Formulário de cadastro bloqueado.')
    } else {
      toast.error('Erro ao alterar status do cadastro.')
    }
    setSavingRegistration(false)
  }

  const handleSaveWhatsapp = async () => {
    setSavingWhatsapp(true)
    const result = await saveWhatsappSettings(whatsappSettings, whatsappEnv)
    if (result.success) {
      toast.success(
        whatsappEnv === 'hydro-civil'
          ? 'Configurações e grupos do WhatsApp salvos para o ambiente Hydro Civil!'
          : 'Configurações e grupos do WhatsApp salvos para o ambiente Barcarena!'
      )
      setIsWhatsappLocked(true)
    } else {
      toast.error('Erro ao salvar as configurações: ' + (result.error || 'Desconhecido'))
    }
    setSavingWhatsapp(false)
  }

  const handleSaveAppearance = async () => {
    setSavingAppearance(true)
    const success = await saveGlobalAppearanceSettings(appearance)
    if (success) {
      toast.success('Aparência salva com sucesso! Atualize a página para ver o resultado caso já tenha sido aplicado globalmente.')
    } else {
      toast.error('Erro ao salvar as configurações de aparência.')
    }
    setSavingAppearance(false)
  }

  const handleBackgroundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const toastId = toast.loading('Enviando imagem...')
    try {
      const fileExt = file.name.split('.').pop()
      const fileName = `bg_${Date.now()}.${fileExt}`
      
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(fileName, file)
        
      if (uploadError) throw uploadError
      
      const { data: { publicUrl } } = supabase.storage
        .from('avatars')
        .getPublicUrl(fileName)
        
      const cssString = `url('${publicUrl}')`
      setAppearance({ ...appearance, backgroundCss: cssString })
      toast.success('Imagem carregada! Não esqueça de clicar em Salvar Fundo.', { id: toastId })
    } catch (err: any) {
      console.error(err)
      toast.error('Erro ao enviar imagem: ' + err.message, { id: toastId })
    }
  }

  const handleResetBackground = () => {
    const defaultCss = `linear-gradient(rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(130, 140, 170, 0.08) 1px, transparent 1px), linear-gradient(135deg, #d0d5ea 0%, #e6e3ee 45%, #fbe1ce 100%)`
    setAppearance({ ...appearance, backgroundCss: defaultCss })
    toast.success('Fundo resetado para o padrão. Clique em Salvar Fundo para confirmar.')
  }

  const handleUnlockWhatsapp = () => {
    if (unlockCodeInput === '966639') {
      setIsWhatsappLocked(false)
      setUnlockCodeModal(false)
      setUnlockCodeInput('')
      toast.success('Configurações liberadas para edição.')
    } else {
      toast.error('Código incorreto.')
    }
  }

  const handleTestDds = async (isToday: boolean) => {
    // Valida se o grupo está configurado (específico ou padrão)
    const targetGroup = whatsappSettings.ddsReminders?.specificGroupId || whatsappSettings.groupId
    if (!targetGroup) {
      toast.error('Você precisa configurar o ID do Grupo (específico ou padrão) antes de testar.')
      return
    }

    const toastId = toast.loading('Enviando lembrete de teste...')
    
    // Tenta montar a URL de forma segura.
    let baseUrl = whatsappSettings.url.trim()
    if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1)
    
    if (baseUrl.includes('painel.w-api.app')) {
      baseUrl = 'https://api.w-api.app/v1'
    } else if (baseUrl.includes('api.w-api.app') && !baseUrl.includes('/v1')) {
      baseUrl = baseUrl + '/v1'
    }

    const endpoint = `${baseUrl}/message/send-text?instanceId=${whatsappSettings.instanceId}`
    
    const message = isToday 
      ? `🟢 *Gestão Sucena - Lembrete Automático*\n\nBom dia! Passando para lembrar que *hoje é o seu dia* de ministrar o DDS.\nTema: *Teste de Lembrete Automático*`
      : `🟢 *Gestão Sucena - Aviso Prévio*\n\nBoa tarde! Passando para lembrar que *amanhã* é você quem irá ministrar o DDS.\nTema: *Teste de Aviso Prévio*`

    try {
      await testWhatsappOnServer({
        data: {
          endpoint,
          token: whatsappSettings.token,
          number: targetGroup, // Mandando para o grupo configurado
          text: message
        }
      })
      
      toast.success('Lembrete de teste enviado com sucesso ao grupo!', { id: toastId })
    } catch (err: any) {
      console.error("Erro da API no teste DDS:", err)
      toast.error(err.message || 'Erro de conexão no teste do DDS.', { id: toastId })
    }
  }

  // Handle general API test
  const handleTestApi = async () => {
    if (!testNumber.trim()) {
      toast.error('Digite um número de WhatsApp válido.')
      return
    }

    setIsTestingApi(true)
    
    // Tenta montar a URL de forma segura.
    let baseUrl = whatsappSettings.url.trim()
    if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1)
    
    // Se o usuário colou a URL do painel (https://painel.w-api.app...), convertemos para a API real
    if (baseUrl.includes('painel.w-api.app')) {
      baseUrl = 'https://api.w-api.app/v1'
    } else if (baseUrl.includes('api.w-api.app') && !baseUrl.includes('/v1')) {
      // Se ele trocou manualmente para api.w-api mas esqueceu o /v1
      baseUrl = baseUrl + '/v1'
    }

    // Pela documentação da W-API:
    const endpoint = `${baseUrl}/messages/send-text?instanceId=${whatsappSettings.instanceId}`
    
    try {
      // Usa proxy pelo servidor para não dar erro de CORS no navegador
      const data = await testWhatsappOnServer({
        data: {
          endpoint,
          token: whatsappSettings.token,
          number: testNumber.replace(/\D/g, ''),
          text: "🟢 *Gestão Sucena* - Teste de integração do WhatsApp concluído com sucesso!"
        }
      })
      
      toast.success('Mensagem enviada com sucesso! Verifique o celular.')
      setTestApiModal(false)
      setTestNumber('')
    } catch (err: any) {
      console.error("Erro da API:", err)
      toast.error(err.message || 'Erro de conexão. Verifique a URL e se a API está rodando.')
    } finally {
      setIsTestingApi(false)
    }
  }

  const handleSavePermissions = async () => {
    setSavingPermissions(true)
    const success = await saveAllPermissions(permissions)
    if (success) {
      toast.success('Permissões salvas com sucesso!')
    } else {
      toast.error('Erro ao salvar permissões.')
    }
    setSavingPermissions(false)
  }

  return (
    <div className={`min-h-screen ${isDark ? 'bg-[#090A0C] text-white' : 'bg-[#faf9f6] text-gray-900'} p-4 md:p-8 pb-32`}>
      
      <div className="max-w-6xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 text-[#D6A72B] mb-2">
              <Shield size={32} />
              <h1 className="text-3xl md:text-4xl tracking-tight">
                Administração
              </h1>
            </div>
            <p className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              Gerencie os usuários do sistema, permissões e acessos.
            </p>
          </div>
          
          <button 
            onClick={() => navigate({ to: '/dashboard' })}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${isDark ? 'bg-white/5 hover:bg-white/10 text-white' : 'bg-black/5 hover:bg-black/10 text-black'}`}
          >
            <ArrowLeft size={18} />
            Voltar
          </button>
        </div>

        {error && (
          <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-3 text-red-500">
            <AlertTriangle className="shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold">Erro ao carregar painel admin.</p>
              <p>{error}</p>
            </div>
          </div>
        )}

        {/* Tabs Navigation */}
        <div className={`flex items-center gap-2 border-b ${isDark ? 'border-white/10' : 'border-black/10'} pb-4`}>
          <button 
            onClick={() => setActiveTab('users')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'users' ? (isDark ? 'bg-white/10 text-white' : 'bg-black text-white') : (isDark ? 'text-gray-400 hover:text-white hover:bg-white/5' : 'text-gray-600 hover:text-black hover:bg-black/5') }`}
          >
            <Users size={18} />
            Usuários e Acessos
          </button>

          <button 
            onClick={() => setActiveTab('ambientes')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'ambientes' ? (isDark ? 'bg-emerald-500/20 text-emerald-400' : 'bg-emerald-50 text-emerald-700') : (isDark ? 'text-gray-400 hover:text-emerald-400 hover:bg-emerald-500/10' : 'text-gray-600 hover:text-emerald-700 hover:bg-emerald-50') }`}
          >
            <MapPin size={18} />
            Acesso a Ambientes
          </button>
          
          <button 
            onClick={() => setActiveTab('whatsapp')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'whatsapp' ? 'bg-[#25D366]/20 text-[#25D366]' : (isDark ? 'text-gray-400 hover:text-[#25D366] hover:bg-[#25D366]/10' : 'text-gray-600 hover:text-[#25D366] hover:bg-[#25D366]/10') }`}
          >
            <MessageCircle size={18} />
            WhatsApp API
          </button>
          
          <button 
            onClick={() => setActiveTab('permissions')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'permissions' ? (isDark ? 'bg-indigo-500/20 text-indigo-400' : 'bg-indigo-50 text-indigo-600') : (isDark ? 'text-gray-400 hover:text-indigo-400 hover:bg-indigo-500/10' : 'text-gray-600 hover:text-indigo-600 hover:bg-indigo-50') }`}
          >
            <Lock size={18} />
            Permissões de Páginas
          </button>

          <button 
            onClick={() => setActiveTab('appearance')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'appearance' ? (isDark ? 'bg-pink-500/20 text-pink-400' : 'bg-pink-50 text-pink-600') : (isDark ? 'text-gray-400 hover:text-pink-400 hover:bg-pink-500/10' : 'text-gray-600 hover:text-pink-600 hover:bg-pink-50') }`}
          >
            <Megaphone size={18} />
            Aparência Global
          </button>
          
          <button 
            onClick={() => setActiveTab('comunicados')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'comunicados' ? (isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-50 text-amber-700') : (isDark ? 'text-gray-400 hover:text-amber-400 hover:bg-amber-500/10' : 'text-gray-600 hover:text-amber-700 hover:bg-amber-50') }`}
          >
            <Megaphone size={18} />
            Comunicados
          </button>

          <button 
            onClick={() => setActiveTab('banners')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${ activeTab === 'banners' ? (isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-50 text-amber-700') : (isDark ? 'text-gray-400 hover:text-amber-400 hover:bg-amber-500/10' : 'text-gray-600 hover:text-amber-700 hover:bg-amber-50') }`}
          >
            <ShieldAlert size={18} />
            Banners de Segurança
          </button>
        </div>

        {activeTab === 'comunicados' && (
          <ComunicadosAdmin isDark={isDark} />
        )}

        {activeTab === 'banners' && (
          <SafetyBannersAdminTab isDark={isDark} />
        )}

        {activeTab === 'users' && (
          <div className={`rounded-2xl p-1 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>

          <div className="p-4 border-b border-gray-200 dark:border-white/5 flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <UserIcon className="text-[#D6A72B]" size={20} />
              Usuários Cadastrados ({users.length})
            </h2>

            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${isDark ? 'bg-[#0a0a0c] border-white/10 focus-within:border-[#D6A72B]' : 'bg-gray-50 border-gray-200 focus-within:border-[#D6A72B]'}`}>
              <Search size={16} className="text-[#5f6472] dark:text-gray-400" />
              <input
                type="text"
                placeholder="Buscar usuário..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="bg-transparent outline-none text-sm w-full sm:w-48 md:w-64"
              />
            </div>
          </div>

          <div className="p-4">
            {loading ? (
              <div className="text-center py-12 text-gray-500">
                Carregando usuários...
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                Nenhum usuário encontrado.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredUsers.slice(0, usersDisplayLimit).map(user => {
                  const sortedAllUsers = [...users].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                  const seqIndex = sortedAllUsers.findIndex(u => u.id === user.id) + 1;
                  const displayId = String(seqIndex).padStart(4, '0');
                  const isUserAdmin = isAdmin(user.name, user.role);
                  const userEnvs = envAccessMap[user.id] !== undefined
                    ? envAccessMap[user.id]
                    : ['barcarena'];

                  return (
                    <div key={user.id} className={`rounded-xl border p-4 ${isDark ? 'bg-[#0a0a0c] border-white/10' : 'bg-gray-50 border-gray-200'}`}>
                      {/* Header do Card */}
                      <div className="flex items-start gap-3 mb-4">
                        <div className="w-12 h-12 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                          {user.avatar_url ? (
                            <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <UserIcon size={24} className="text-[#5f6472] dark:text-gray-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold truncate">{user.name}</div>
                          <div className="text-xs text-gray-500">ID: {displayId}</div>
                          <div className="text-xs text-gray-500 truncate">{user.email}</div>
                        </div>
                        {/* Status Badge */}
                        {user.banned_until ? (
                          <span className="px-2 py-1 text-[10px] font-bold rounded-full bg-red-500/20 text-red-500 whitespace-nowrap">
                            Bloqueado
                          </span>
                        ) : (
                          <span className="px-2 py-1 text-[10px] font-bold rounded-full bg-green-500/20 text-green-500 whitespace-nowrap">
                            Ativo
                          </span>
                        )}
                      </div>

                      {/* Info Row */}
                      <div className="flex flex-wrap gap-2 mb-4">
                        <span className={`px-2.5 py-1 text-[11px] font-bold rounded-full ${user.role?.toLowerCase().includes('admin') || user.role?.toLowerCase().includes('diretor') ? 'bg-yellow-500/20 text-[#D6A72B]' : 'bg-blue-500/10 text-blue-500 dark:text-blue-400'}`}>
                          {user.role || 'Usuário'}
                        </span>
                        {isUserAdmin ? (
                          <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-yellow-500/15 text-[#D6A72B] border border-yellow-500/30">
                            Admin
                          </span>
                        ) : userEnvs.map(envId => {
                          const isReab = envId === 'barcarena'
                          return (
                            <span key={envId} className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${isReab ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30' : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'}`}>
                              {isReab ? 'Reab.' : 'Civil'}
                            </span>
                          )
                        })}
                      </div>

                      {/* Ações */}
                      <div className="flex gap-2 pt-3 border-t border-gray-200 dark:border-white/10">
                        <button
                          onClick={() => {
                            setEditingUser(user)
                            setEditName(user.name)
                            setEditRole(user.role)
                            setEditPassword('')
                            setGeneratedTempPassword(null)
                            setCopiedTempPassword(false)
                            const currentAccess = envAccessMap[user.id] !== undefined ? envAccessMap[user.id] : ['barcarena']
                            setEditUserEnvAccess(currentAccess)
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-blue-500 hover:bg-blue-500/10 transition-colors text-sm font-medium"
                          title="Editar"
                        >
                          <Edit2 size={16} />
                          <span className="hidden sm:inline">Editar</span>
                        </button>

                        <button
                          onClick={() => setBlockUserModal(user)}
                          className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg transition-colors text-sm font-medium ${user.banned_until ? 'text-green-500 hover:bg-green-500/10' : 'text-orange-500 hover:bg-orange-500/10'}`}
                          title={user.banned_until ? "Desbloquear" : "Bloquear"}
                        >
                          {user.banned_until ? <ShieldAlert size={16} /> : <Ban size={16} />}
                          <span className="hidden sm:inline">{user.banned_until ? 'Desbloq.' : 'Bloq.'}</span>
                        </button>

                        <button
                          onClick={() => {
                            setDeleteUserModal(user)
                            setDeleteEmailInput('')
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors text-sm font-medium"
                          title="Excluir"
                        >
                          <Trash2 size={16} />
                          <span className="hidden sm:inline">Excluir</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-center pt-4 gap-3">
                {usersDisplayLimit > 9 && (
                  <button
                    onClick={() => setUsersDisplayLimit(9)}
                    className="px-4 py-2 rounded-xl text-sm font-medium text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                  >
                    Mostrar menos
                  </button>
                )}
                <button
                  onClick={() => setUsersDisplayLimit(usersDisplayLimit + 9)}
                  className="px-6 py-2.5 rounded-xl text-sm font-medium border border-gray-300 dark:border-white/20 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
                >
                  Mostrar mais
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      )}

      </div>

      {activeTab === 'users' && (
        <div className="max-w-6xl mx-auto mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          
          {/* Registration Toggle */}
        <div className={`rounded-2xl p-6 shadow-sm border flex flex-col justify-between ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <div>
            <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
              {registrationOpen ? (
                <Unlock className="text-green-500" size={20} />
              ) : (
                <Lock className="text-red-500" size={20} />
              )}
              Status do Cadastro
            </h2>
            <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              Determine se a opção de <strong>Criar Nova Conta</strong> deve aparecer na tela de login inicial. Ideal para bloquear cadastros quando não forem necessários.
            </p>
          </div>
          
          <button 
            onClick={handleToggleRegistration}
            disabled={savingRegistration}
            className={`w-full py-3 px-4 font-bold rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2 ${registrationOpen ? 'bg-red-500/10 text-red-500 hover:bg-red-500/20' : 'bg-green-500 text-white hover:bg-green-600' }`}
          >
            {registrationOpen ? 'Desativar Cadastros' : 'Ativar Cadastros'}
          </button>
        </div>

        {/* Roles Manager */}
        <div className={`rounded-2xl p-6 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
            <Shield className="text-[#D6A72B]" size={20} />
            Gerenciar Cargos Disponíveis
          </h2>
          <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            Esses cargos aparecerão como opções na tela de cadastro e na edição de perfil.
          </p>

          <div className="flex flex-wrap gap-2 mb-6">
            {availableRoles.map(role => (
              <div key={role} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm border ${isDark ? 'bg-white/5 border-white/10 text-gray-200' : 'bg-black/5 border-black/10 text-gray-700'}`}>
                {role}
                <button 
                  onClick={() => setRemoveRoleModal(role)}
                  disabled={savingRoles}
                  className="p-0.5 rounded-full hover:bg-red-500/20 hover:text-red-500 transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <input 
              type="text" 
              value={newRole}
              onChange={e => setNewRole(e.target.value)}
              placeholder="Digite um novo cargo..."
              className={`px-4 py-2 rounded-xl text-sm border outline-none transition-colors w-64 ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-gray-50 border-gray-200 focus:border-[#D6A72B]'}`}
              onKeyDown={e => e.key === 'Enter' && handleAddRole()}
            />
            <button 
              onClick={handleAddRole}
              disabled={savingRoles || !newRole.trim()}
              className="flex items-center gap-2 px-4 py-2 bg-[#D6A72B] hover:bg-[#E2BB57] text-black font-semibold rounded-xl text-sm transition-colors disabled:opacity-50"
            >
              <Plus size={16} />
              Adicionar
            </button>
          </div>
        </div>
      </div>
      )}

      {activeTab === 'whatsapp' && (
        /* WhatsApp API Tab */
        <div className={`max-w-6xl mx-auto mt-8 rounded-2xl p-6 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-full bg-[#25D366]/20 flex items-center justify-center text-[#25D366]">
              <MessageCircle size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold">WhatsApp API (W-API)</h2>
              <p className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>Configure a instância e envie mensagens automáticas</p>
            </div>
          </div>

          {/* Banner de Isolamento de Grupos por Ambiente */}
          <div className="mt-6 mb-4 p-4 rounded-2xl border border-blue-500/30 bg-blue-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-500/20 text-blue-400 shrink-0">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">Isolamento de Grupos por Ambiente</h4>
                  <span className="text-[10px] uppercase font-bold px-2.5 py-0.5 rounded-full bg-blue-600 text-white">
                    Mesma API W-API · Grupos Isolados
                  </span>
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                  A instância W-API (URL, Instance ID, Token) é a mesma para todo o sistema. Os IDs dos grupos abaixo são configurados e salvos para o ambiente selecionado.
                </p>
              </div>
            </div>

            <div className="flex items-center bg-black/20 dark:bg-black/40 p-1.5 rounded-xl border border-white/10 shrink-0 gap-1">
              <button
                type="button"
                onClick={() => {
                  setWhatsappEnv('barcarena')
                  loadWhatsappForEnv('barcarena')
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  whatsappEnv === 'barcarena'
                    ? 'bg-amber-500 text-white shadow-xs font-bold'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Reabilitação (Barcarena)
              </button>
              <button
                type="button"
                onClick={() => {
                  setWhatsappEnv('hydro-civil')
                  loadWhatsappForEnv('hydro-civil')
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  whatsappEnv === 'hydro-civil'
                    ? 'bg-blue-600 text-white shadow-xs font-bold'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Hydro Civil
              </button>
            </div>
          </div>

          <div className="mt-8 space-y-6">
            <h3 className="text-lg font-bold">Configuração da Instância</h3>
            <p className={`text-sm mb-4 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>Informe a URL base da instância W-API, o ID da instância e o Token de autenticação.</p>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold mb-2">URL da Instância</label>
                <input 
                  type="text" 
                  value={whatsappSettings.url}
                  onChange={e => setWhatsappSettings({...whatsappSettings, url: e.target.value})}
                  disabled={isWhatsappLocked}
                  className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                  placeholder="Ex: https://painel.w-api.app/app/instances"
                />
              </div>
              
              <div>
                <label className="block text-sm font-semibold mb-2">Instance ID</label>
                <input 
                  type="text" 
                  value={whatsappSettings.instanceId}
                  onChange={e => setWhatsappSettings({...whatsappSettings, instanceId: e.target.value})}
                  disabled={isWhatsappLocked}
                  className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                  placeholder="Ex: LITE-GU764..."
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">Token</label>
              <input 
                type="password" 
                value={whatsappSettings.token}
                onChange={e => setWhatsappSettings({...whatsappSettings, token: e.target.value})}
                disabled={isWhatsappLocked}
                className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                placeholder="••••••••••••••••••••••"
              />
            </div>

            <div className="p-4 rounded-xl border border-white/10 bg-black/10">
              <WhatsappGroupIdField
                label="ID do Grupo Padrão / Geral (opcional)"
                value={whatsappSettings.groupId}
                onChange={val => setWhatsappSettings(prev => ({ ...prev, groupId: val }))}
                disabled={isWhatsappLocked}
                placeholder="Ex: 120363374999567363@g.us"
                helpText="Informe o ID do grupo do WhatsApp (formato: ...@g.us). Será usado como grupo padrão para alertas que não tiverem grupo específico configurado."
                recommendedGroupId="120363374999567363@g.us"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">📱 Telefone do Administrador (privado)</label>
              <input 
                type="text" 
                value={whatsappSettings.adminPhone || ''}
                onChange={e => setWhatsappSettings({...whatsappSettings, adminPhone: e.target.value})}
                disabled={isWhatsappLocked}
                className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                placeholder="Ex: 5591999999999"
              />
              <p className={`text-xs mt-2 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Telefone do admin para receber lembretes privados (somente para você). Formato: DDI+DDD+Número, sem espaços. Ex: <strong>5591999998888</strong></p>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">Intervalo entre envios (segundos)</label>
              <input 
                type="number" 
                value={whatsappSettings.interval}
                onChange={e => setWhatsappSettings({...whatsappSettings, interval: parseInt(e.target.value) || 30})}
                min="5"
                disabled={isWhatsappLocked}
                className={`w-full max-w-[200px] px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
              />
              <p className={`text-xs mt-2 ${isDark ? 'text-gray-400' : 'text-gray-500'} leading-relaxed`}>
                Aguarda esse tempo entre cada mensagem para evitar bloqueio/banimento do número no WhatsApp. Recomendado: 5–15s.<br/>
                <span className="text-[#25D366]">✧ Todas as mensagens automáticas entram em uma fila global e respeitam este intervalo — mesmo quando disparadas no mesmo horário.</span>
              </p>
            </div>

            {/* Nova Seção: Lembrete Automático do DDS */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Bell size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Lembrete Automático do DDS
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagens automáticas no WhatsApp do palestrante agendado, com base no horário do Pará.
              </p>

              <div className="space-y-4">
                {/* Lembrete 06h */}
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, ddsReminders: { ...prev.ddsReminders!, enabled_0600: !prev.ddsReminders?.enabled_0600 } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.ddsReminders?.enabled_0600 ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.ddsReminders?.enabled_0600 ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Lembrete às 06:00h do dia do DDS (hoje é o seu dia)</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia somente no grupo do DDS</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.ddsReminders?.enabled_0600 ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {whatsappSettings.ddsReminders?.enabled_0600 ? 'Ativo' : 'Inativo'}
                    </span>
                    <button 
                      onClick={() => handleTestDds(true)}
                      disabled={!isWhatsappLocked && !whatsappSettings.url}
                      className={`flex items-center gap-2 px-4 py-2 border rounded-full text-sm font-medium transition-colors ${isDark ? 'border-white/20 hover:bg-white/5 text-[#1c1d21] dark:text-white' : 'border-gray-300 hover:bg-black/5 text-black'} ${(!isWhatsappLocked && !whatsappSettings.url) ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <Play size={14} /> Testar
                    </button>
                  </div>
                </div>

                {/* Aviso 16h */}
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, ddsReminders: { ...prev.ddsReminders!, enabled_1600: !prev.ddsReminders?.enabled_1600 } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.ddsReminders?.enabled_1600 ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.ddsReminders?.enabled_1600 ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Aviso 1 dia antes às 16:00h (você palestra amanhã)</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia somente no WhatsApp privado do palestrante</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.ddsReminders?.enabled_1600 ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {whatsappSettings.ddsReminders?.enabled_1600 ? 'Ativo' : 'Inativo'}
                    </span>
                    <button 
                      onClick={() => handleTestDds(false)}
                      disabled={!isWhatsappLocked && !whatsappSettings.url}
                      className={`flex items-center gap-2 px-4 py-2 border rounded-full text-sm font-medium transition-colors ${isDark ? 'border-white/20 hover:bg-white/5 text-[#1c1d21] dark:text-white' : 'border-gray-300 hover:bg-black/5 text-black'} ${(!isWhatsappLocked && !whatsappSettings.url) ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <Play size={14} /> Testar
                    </button>
                  </div>
                </div>

                {/* ID do grupo específico */}
                <div className={`p-6 rounded-xl border mt-6 ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <h4 className="flex items-center gap-2 font-bold mb-3 text-sm">
                    <Megaphone size={16} className="text-[#D6A72B]" />
                    ID do grupo para mensagens do DDS
                  </h4>
                  <p className={`text-sm mb-4 leading-relaxed ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    Este grupo receberá <strong>todas as mensagens automáticas relacionadas ao DDS</strong>: lembretes do palestrante, aviso 1 dia antes e a <strong>foto da Lista de Presença</strong> postada no dia. Se deixar em branco, será usado o grupo padrão configurado acima.
                  </p>
                  <WhatsappGroupIdField
                    value={whatsappSettings.ddsReminders?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, ddsReminders: { ...prev.ddsReminders!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os lembretes de DDS serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
                
                <p className={`text-xs mt-4 ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  Requisitos: integração W-API habilitada, palestrante com usuário interno cadastrado e número de WhatsApp preenchido no perfil. Lembre-se de salvar a configuração após alterar estes botões.
                </p>
              </div>
            </div>

            {/* Nova Seção: Notificações do App Motorista */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Smartphone size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações do App Motorista
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagens automáticas quando houver registro/correção de anomalias ou alterações de status da operação.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, appMotoristaAlerts: { ...prev.appMotoristaAlerts!, enabled: !prev.appMotoristaAlerts?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.appMotoristaAlerts?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.appMotoristaAlerts?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Alertas e Anomalias</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.appMotoristaAlerts?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.appMotoristaAlerts?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.appMotoristaAlerts?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, appMotoristaAlerts: { ...prev.appMotoristaAlerts!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas e anomalias serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363402703768386@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Entrada e Saída de Equipamentos */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">🚜</span>
                Notificações de Movimentação de Equipamentos
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagens automáticas quando houver registro de entrada ou saída de equipamentos da obra.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, equipamentosMovimentacao: { ...prev.equipamentosMovimentacao!, enabled: !prev.equipamentosMovimentacao?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.equipamentosMovimentacao?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.equipamentosMovimentacao?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Entrada e Saída</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.equipamentosMovimentacao?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.equipamentosMovimentacao?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.equipamentosMovimentacao?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, equipamentosMovimentacao: { ...prev.equipamentosMovimentacao!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de entrada e saída de equipamentos serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363402703768386@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Equipamento Quebrado e Emprestado */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">⚠️</span>
                Notificações de Equipamentos (Mobilizado / Desmobilizado / Quebrado / Emprestado)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagens automáticas para o grupo de Avisos quando um equipamento for mobilizado, desmobilizado, marcado como quebrado ou emprestado para outra empresa.
              </p>

              <div className="space-y-4">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        equipamentosStatusAlerts: {
                          ...prev.equipamentosStatusAlerts!,
                          enabled_mobilizado: !(prev.equipamentosStatusAlerts?.enabled_mobilizado ?? true)
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.equipamentosStatusAlerts?.enabled_mobilizado ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.equipamentosStatusAlerts?.enabled_mobilizado ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Alerta de Equipamento Novo Mobilizado</span>
                      <span className={`text-[11px] font-medium ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Dispara aviso no grupo com todos os detalhes do equipamento e data/hora da mobilização</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.equipamentosStatusAlerts?.enabled_mobilizado ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.equipamentosStatusAlerts?.enabled_mobilizado ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        equipamentosStatusAlerts: {
                          ...prev.equipamentosStatusAlerts!,
                          enabled_desmobilizado: !(prev.equipamentosStatusAlerts?.enabled_desmobilizado ?? true)
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.equipamentosStatusAlerts?.enabled_desmobilizado ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.equipamentosStatusAlerts?.enabled_desmobilizado ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Alerta de Equipamento Desmobilizado</span>
                      <span className={`text-[11px] font-medium ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Dispara aviso no grupo com data, hora e motivo da desmobilização</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.equipamentosStatusAlerts?.enabled_desmobilizado ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.equipamentosStatusAlerts?.enabled_desmobilizado ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        equipamentosStatusAlerts: {
                          ...prev.equipamentosStatusAlerts!,
                          enabled_quebrado: !(prev.equipamentosStatusAlerts?.enabled_quebrado ?? true)
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.equipamentosStatusAlerts?.enabled_quebrado ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.equipamentosStatusAlerts?.enabled_quebrado ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Alerta de Equipamento Quebrado</span>
                      <span className={`text-[11px] font-medium ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Dispara aviso no grupo com motivo do defeito e observações</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.equipamentosStatusAlerts?.enabled_quebrado ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.equipamentosStatusAlerts?.enabled_quebrado ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        equipamentosStatusAlerts: {
                          ...prev.equipamentosStatusAlerts!,
                          enabled_emprestado: !(prev.equipamentosStatusAlerts?.enabled_emprestado ?? true)
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.equipamentosStatusAlerts?.enabled_emprestado ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.equipamentosStatusAlerts?.enabled_emprestado ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Aviso de Equipamento Emprestado</span>
                      <span className={`text-[11px] font-medium ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Dispara aviso no grupo com empresa que recebeu e data/hora</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.equipamentosStatusAlerts?.enabled_emprestado ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.equipamentosStatusAlerts?.enabled_emprestado ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    label="ID do Grupo para Avisos de Equipamentos (Mobilizado / Desmobilizado / Quebrado / Emprestado)"
                    value={whatsappSettings.equipamentosStatusAlerts?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      equipamentosStatusAlerts: {
                        enabled_mobilizado: prev.equipamentosStatusAlerts?.enabled_mobilizado ?? true,
                        enabled_desmobilizado: prev.equipamentosStatusAlerts?.enabled_desmobilizado ?? true,
                        enabled_quebrado: prev.equipamentosStatusAlerts?.enabled_quebrado ?? true,
                        enabled_emprestado: prev.equipamentosStatusAlerts?.enabled_emprestado ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de equipamento mobilizado, desmobilizado, quebrado e emprestado serão enviados para este grupo específico (padrão: Grupo de Avisos)."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Inspeção de Cintas */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">🔗</span>
                Notificações de Inspeção de Cintas
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia aviso todo dia 1º do mês para o grupo com a lista de cintas a inspecionar. Também notifica quando uma cinta é marcada como inspecionada no sistema.
              </p>

              <div className="space-y-6">
                {/* Toggle ativo/inativo */}
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, cintasInspection: { ...prev.cintasInspection!, enabled: !prev.cintasInspection?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.cintasInspection?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.cintasInspection?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar notificações de Inspeção de Cintas</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Aviso no dia 1º + confirmação ao inspecionar</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.cintasInspection?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.cintasInspection?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                {/* ID do grupo */}
                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <h4 className="flex items-center gap-2 font-bold mb-3 text-sm">
                    <Megaphone size={16} className="text-[#D6A72B]" />
                    ID do grupo para mensagens de Cintas
                  </h4>
                  <p className={`text-sm mb-4 leading-relaxed ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    Este grupo receberá o <strong>aviso mensal (dia 1º)</strong> com a lista de cintas pendentes e a <strong>confirmação de cada inspeção registrada</strong>. Se deixar em branco, será usado o grupo padrão configurado acima.
                  </p>
                  <WhatsappGroupIdField
                    label="ID do grupo específico para Cintas"
                    value={whatsappSettings.cintasInspection?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, cintasInspection: { ...prev.cintasInspection!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, as notificações de inspeção de cintas serão enviadas para este grupo específico."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>

                {/* Templates editáveis */}
                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'} space-y-5`}>
                  <h4 className="font-bold text-sm mb-2">Modelos de mensagem</h4>

                  <div>
                    <label className="block text-xs font-semibold mb-1">🗓️ Aviso mensal (dia 1º do mês)</label>
                    <p className={`text-[11px] mb-2 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Variáveis: <code>{'{mes}'}</code>, <code>{'{cor}'}</code>, <code>{'{lista_cintas}'}</code></p>
                    <textarea
                      value={whatsappSettings.messageTemplates?.cintasAvisoMensal || ''}
                      onChange={e => setWhatsappSettings(prev => ({ ...prev, messageTemplates: { ...prev.messageTemplates!, cintasAvisoMensal: e.target.value } }))}
                      disabled={isWhatsappLocked}
                      rows={6}
                      className={`w-full px-4 py-3 rounded-lg border outline-none transition-colors text-sm font-mono ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-white border-gray-300 focus:border-[#D6A72B]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1">✅ Confirmação de cinta inspecionada</label>
                    <p className={`text-[11px] mb-2 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>Variáveis: <code>{'{tag}'}</code>, <code>{'{descricao}'}</code>, <code>{'{cor}'}</code>, <code>{'{data}'}</code>, <code>{'{responsavel}'}</code></p>
                    <textarea
                      value={whatsappSettings.messageTemplates?.cintasInspecionada || ''}
                      onChange={e => setWhatsappSettings(prev => ({ ...prev, messageTemplates: { ...prev.messageTemplates!, cintasInspecionada: e.target.value } }))}
                      disabled={isWhatsappLocked}
                      rows={6}
                      className={`w-full px-4 py-3 rounded-lg border outline-none transition-colors text-sm font-mono ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-white border-gray-300 focus:border-[#D6A72B]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                    />
                  </div>
                </div>

                <p className={`text-xs mt-4 ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  Requisitos: integração W-API habilitada e grupo de WhatsApp configurado. Lembre-se de salvar após alterar estas configurações.
                </p>
              </div>
            </div>

            {/* Nova Seção: Envio Automático de Requisições */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Send size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Envio Automático de Requisições
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Quando habilitado, ao finalizar uma requisição (EPI ou Material) o sistema envia automaticamente para o <strong>grupo configurado</strong> uma mensagem com os detalhes dos itens e a <strong>imagem da requisição</strong>, respeitando o intervalo de segurança configurado.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, requisitionAlerts: { ...prev.requisitionAlerts!, enabled: !prev.requisitionAlerts?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.requisitionAlerts?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.requisitionAlerts?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio automático ao finalizar uma requisição</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.requisitionAlerts?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.requisitionAlerts?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.requisitionAlerts?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, requisitionAlerts: { ...prev.requisitionAlerts!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de requisições de almoxarifado/EPI serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363406691114696@g.us"
                  />
                </div>
                
                <p className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  Requisitos: integração W-API habilitada e ID do grupo preenchido. Lembre-se de salvar a configuração após alterar este botão.
                </p>
              </div>
            </div>

            {/* Nova Seção: Envio Automático de Lembretes */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Bell size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Envio Automático de Lembretes
              </h2>
              <div className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Quando habilitado, o sistema envia automaticamente os lembretes respeitando o agendamento:
                <ul className="list-disc ml-5 mt-2 space-y-1">
                  <li>Lembretes <strong>com horário definido</strong> são enviados no horário escolhido (Pará/Brasília UTC-3).</li>
                  <li>Lembretes <strong>sem horário</strong> são enviados às 06:00h da manhã.</li>
                  <li>Se houver aviso antecipado (ex: 1 dia antes), o envio antecipado é realizado às <strong>16:00h</strong> daquele dia.</li>
                  <li>Lembretes <strong>recorrentes</strong> (dias da semana) são enviados no horário configurado.</li>
                  <li>Se mencionar <strong>todos</strong> → vai para o <strong>grupo configurado</strong>; senão → vai no <strong>privado</strong> do criador e dos usuários mencionados.</li>
                  <li>Se o criador adiar o lembrete para outro dia, o envio do WhatsApp também é <strong>adiado automaticamente</strong> para a nova data.</li>
                </ul>
              </div>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, reminders: { ...prev.reminders!, enabled: !prev.reminders?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.reminders?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.reminders?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio automático de lembretes no horário agendado</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.reminders?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.reminders?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.reminders?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, reminders: { ...prev.reminders!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os lembretes gerais serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
                
                <p className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  Requisitos: integração W-API habilitada, ID do grupo preenchido (para lembretes de "todos") e usuários com WhatsApp cadastrado (para envios privados). Lembre-se de salvar a configuração após alterar este botão.
                </p>
              </div>
            </div>
            {/* Nova Seção: Envio Automático da Lista de Presença */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Send size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Envio Automático da Lista de Presença
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Quando habilitado, ao <strong>salvar a Lista de Presença diária</strong> (Gabião, Jardinagem, ADM, Transporte ou nova area criada) o sistema envia automaticamente para o <strong>grupo configurado</strong> o <strong>texto formatado</strong> com presentes, ausentes e total da área, respeitando o intervalo de segurança configurado.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, attendanceAlerts: { ...prev.attendanceAlerts!, enabled: !prev.attendanceAlerts?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.attendanceAlerts?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.attendanceAlerts?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio automático ao salvar a Lista de Presença</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.attendanceAlerts?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.attendanceAlerts?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.attendanceAlerts?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, attendanceAlerts: { ...prev.attendanceAlerts!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, a lista de presença será enviada para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
                
                <p className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  Requisitos: integração W-API habilitada e <strong>ID do grupo</strong> preenchido (use o campo acima para enviar para um grupo diferente do padrão). Lembre-se de salvar a configuração após alterar este botão.
                </p>
              </div>
              </div>
            <div className="mt-8 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Package size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Alertas de Pedidos de Compra
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Configure o envio automático de mensagens e fotos de novos Pedidos de Compra.
              </p>

              <div className="space-y-4">
                <div className="flex items-center justify-between p-6 rounded-xl border border-white/5 bg-black/5 dark:bg-white/5 transition-all">
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => setWhatsappSettings(prev => ({ ...prev, purchaseOrders: { ...prev.purchaseOrders!, enabled_group: !prev.purchaseOrders?.enabled_group } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.purchaseOrders?.enabled_group ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.purchaseOrders?.enabled_group ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Enviar notificações para um Grupo com a foto do pedido</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.purchaseOrders?.enabled_group ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.purchaseOrders?.enabled_group ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-6 rounded-xl border border-white/5 bg-black/5 dark:bg-white/5 transition-all">
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => setWhatsappSettings(prev => ({ ...prev, purchaseOrders: { ...prev.purchaseOrders!, enabled_individual: !prev.purchaseOrders?.enabled_individual } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.purchaseOrders?.enabled_individual ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.purchaseOrders?.enabled_individual ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Enviar mensagens individuais (DM) para os responsáveis do pedido</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.purchaseOrders?.enabled_individual ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.purchaseOrders?.enabled_individual ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    label="ID do grupo específico para Pedidos de Compra (opcional)"
                    value={whatsappSettings.purchaseOrders?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, purchaseOrders: { ...prev.purchaseOrders!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Se não preenchido, os pedidos de compra serão enviados para o grupo padrão configurado na seção principal."
                    recommendedGroupId="120363406691114696@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Alerta de ASO Vencendo */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">🏥</span>
                Alerta de ASO Vencendo
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia automaticamente um aviso no WhatsApp quando um ASO (Atestado de Saúde Ocupacional) estiver com vencimento nos próximos dias.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, asoVencendo: { ...prev.asoVencendo!, enabled: !prev.asoVencendo?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.asoVencendo?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.asoVencendo?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar alertas de ASO vencendo</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia quando faltam {whatsappSettings.asoVencendo?.diasAntecipacao || 20} dias para o vencimento</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.asoVencendo?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.asoVencendo?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div>
                      <label className="block text-xs font-semibold mb-2">Quantidade de dias para aviso antecipado</label>
                      <input
                        type="number"
                        value={whatsappSettings.asoVencendo?.diasAntecipacao || 15}
                        onChange={e => setWhatsappSettings(prev => ({ ...prev, asoVencendo: { ...prev.asoVencendo!, diasAntecipacao: parseInt(e.target.value) || 15 } }))}
                        disabled={isWhatsappLocked}
                        min="1"
                        max="90"
                        className={`w-full px-4 py-3 rounded-lg border outline-none transition-colors text-sm ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-white border-gray-300 focus:border-[#D6A72B]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                      />
                      <p className={`text-xs mt-2 ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                        Quantos dias antes do vencimento o alerta deve ser enviado.
                      </p>
                    </div>
                  </div>

                  <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div>
                      <WhatsappGroupIdField
                        label="ID do grupo para alertas de ASO"
                        value={whatsappSettings.asoVencendo?.specificGroupId || ''}
                        onChange={val => setWhatsappSettings(prev => ({ ...prev, asoVencendo: { ...prev.asoVencendo!, specificGroupId: val } }))}
                        disabled={isWhatsappLocked}
                        helpText="Grupo que receberá os alertas de ASO vencendo."
                        recommendedGroupId="120363374999567363@g.us"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Nova Seção: Relatório Diário de Equipamentos */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">📊</span>
                Relatório Diário de Equipamentos
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia automaticamente um relatório diário com a quantidade de equipamentos operando e em manutenção. Se houver equipamentos fora por manutenção, inclui o tempo desde que entrou em manutenção.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, relatorioDiarioEquipamentos: { ...prev.relatorioDiarioEquipamentos!, enabled: !prev.relatorioDiarioEquipamentos?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.relatorioDiarioEquipamentos?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.relatorioDiarioEquipamentos?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar relatório diário de equipamentos</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia diariamente às {whatsappSettings.relatorioDiarioEquipamentos?.horaEnvio || '08:00'}</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.relatorioDiarioEquipamentos?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.relatorioDiarioEquipamentos?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div>
                      <label className="block text-xs font-semibold mb-2">Horário de envio (formato HH:MM)</label>
                      <input
                        type="time"
                        value={whatsappSettings.relatorioDiarioEquipamentos?.horaEnvio || '08:00'}
                        onChange={e => setWhatsappSettings(prev => ({ ...prev, relatorioDiarioEquipamentos: { ...prev.relatorioDiarioEquipamentos!, horaEnvio: e.target.value } }))}
                        disabled={isWhatsappLocked}
                        className={`w-full px-4 py-3 rounded-lg border outline-none transition-colors text-sm ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-white border-gray-300 focus:border-[#D6A72B]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                      />
                      <p className={`text-xs mt-2 ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                        Horário no fuso de Brasília (UTC-3).
                      </p>
                    </div>
                  </div>

                  <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <WhatsappGroupIdField
                      label="ID do grupo para relatório diário de equipamentos"
                      value={whatsappSettings.relatorioDiarioEquipamentos?.specificGroupId || ''}
                      onChange={val => setWhatsappSettings(prev => ({ ...prev, relatorioDiarioEquipamentos: { ...prev.relatorioDiarioEquipamentos!, specificGroupId: val } }))}
                      disabled={isWhatsappLocked}
                      helpText="Grupo que receberá o relatório diário de equipamentos."
                      recommendedGroupId="120363402703768386@g.us"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Nova Seção: Alertas de Estoque Mínimo */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Package size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Alertas de Estoque Mínimo
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Quando a quantidade de qualquer item atingir ou ficar abaixo do nível de estoque mínimo configurado, o sistema dispara um alerta visível na interface e uma mensagem no grupo do WhatsApp.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, estoqueMinimo: { ...prev.estoqueMinimo!, enabled: !prev.estoqueMinimo?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.estoqueMinimo?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.estoqueMinimo?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar alertas de estoque mínimo</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia para o grupo configurado quando o estoque atingir o mínimo</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.estoqueMinimo?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.estoqueMinimo?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    label="ID do grupo para alertas de estoque mínimo"
                    value={whatsappSettings.estoqueMinimo?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, estoqueMinimo: { ...prev.estoqueMinimo!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Grupo que receberá os alertas quando o estoque atingir o mínimo. Se deixar em branco, será usado o grupo padrão."
                    recommendedGroupId="120363406691114696@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Alteração de Estoque */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <RefreshCw size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Alteração de Quantidade
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia uma mensagem automática ao grupo do WhatsApp sempre que a quantidade de um item for alterada (entrada ou saída), contendo: nome do usuário, nome do item, quantidade anterior e nova quantidade.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, estoqueAlteracao: { ...prev.estoqueAlteracao!, enabled: !prev.estoqueAlteracao?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.estoqueAlteracao?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.estoqueAlteracao?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar notificações de alteração de quantidade</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Notifica cada alteração de estoque no WhatsApp</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.estoqueAlteracao?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.estoqueAlteracao?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    label="ID do grupo para notificações de alteração de quantidade"
                    value={whatsappSettings.estoqueAlteracao?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, estoqueAlteracao: { ...prev.estoqueAlteracao!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Grupo que receberá as notificações de alteração de estoque. Se deixar em branco, será usado o grupo padrão."
                    recommendedGroupId="120363406691114696@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Transferência de Estoque entre Ambientes */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <span className="text-xl">🔄</span>
                Notificações de Transferência de Estoque (Ambientes)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia automaticamente uma mensagem detalhada para o WhatsApp de Estoque sempre que qualquer EPI, ferramenta ou material for transferido de um contrato/ambiente para outro.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({ ...prev, estoqueTransferencia: { ...prev.estoqueTransferencia!, enabled: !prev.estoqueTransferencia?.enabled } }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${whatsappSettings.estoqueTransferencia?.enabled ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${whatsappSettings.estoqueTransferencia?.enabled ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm block">Ativar envio de transferências entre ambientes</span>
                      <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Detalha origem, destino, quantidade, saldos e responsável</span>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${whatsappSettings.estoqueTransferencia?.enabled ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {whatsappSettings.estoqueTransferencia?.enabled ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    label="ID do grupo para transferências de estoque"
                    value={whatsappSettings.estoqueTransferencia?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({ ...prev, estoqueTransferencia: { ...prev.estoqueTransferencia!, specificGroupId: val } }))}
                    disabled={isWhatsappLocked}
                    helpText="Grupo que receberá os detalhes de transferências entre contratos. Padrão: Grupo de Estoque."
                    recommendedGroupId="120363406691114696@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Inspeção de Canteiro */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <HardHat size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Inspeção de Canteiro
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Disparos automáticos no grupo do WhatsApp para novas inspeções agendadas, alerta às 07:00 da manhã no dia da inspeção, e aviso em tempo real a cada item corrigido.
              </p>

              <div className="space-y-6">
                <div className="space-y-3">
                  {/* Agendamento */}
                  <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          inspecaoCanteiro: {
                            ...prev.inspecaoCanteiro!,
                            enabled_agendamento: !(prev.inspecaoCanteiro?.enabled_agendamento ?? true)
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.inspecaoCanteiro?.enabled_agendamento ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.inspecaoCanteiro?.enabled_agendamento ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <div>
                        <span className="font-semibold text-sm block">Notificar no grupo ao salvar/agendar nova inspeção</span>
                        <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia data, local, responsável e pontos de atenção assim que for salva</span>
                      </div>
                    </div>
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.inspecaoCanteiro?.enabled_agendamento ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {(whatsappSettings.inspecaoCanteiro?.enabled_agendamento ?? true) ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  {/* Dia da Inspeção às 07:00 */}
                  <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          inspecaoCanteiro: {
                            ...prev.inspecaoCanteiro!,
                            enabled_dia_inspecao_0700: !(prev.inspecaoCanteiro?.enabled_dia_inspecao_0700 ?? true)
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.inspecaoCanteiro?.enabled_dia_inspecao_0700 ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.inspecaoCanteiro?.enabled_dia_inspecao_0700 ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <div>
                        <span className="font-semibold text-sm block">Aviso matinal às 07:00 no dia da inspeção</span>
                        <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Dispara mensagem às 07h relembrando os pontos pendentes para a fiscalização</span>
                      </div>
                    </div>
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.inspecaoCanteiro?.enabled_dia_inspecao_0700 ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {(whatsappSettings.inspecaoCanteiro?.enabled_dia_inspecao_0700 ?? true) ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  {/* Correção de Item */}
                  <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          inspecaoCanteiro: {
                            ...prev.inspecaoCanteiro!,
                            enabled_correcao_item: !(prev.inspecaoCanteiro?.enabled_correcao_item ?? true)
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.inspecaoCanteiro?.enabled_correcao_item ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.inspecaoCanteiro?.enabled_correcao_item ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <div>
                        <span className="font-semibold text-sm block">Notificar a cada correção de item salva</span>
                        <span className={`text-[11px] font-medium uppercase tracking-wider ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>↳ Envia o item corrigido, quem realizou e o que foi feito na hora</span>
                      </div>
                    </div>
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.inspecaoCanteiro?.enabled_correcao_item ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {(whatsappSettings.inspecaoCanteiro?.enabled_correcao_item ?? true) ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                </div>

                {/* ID do grupo específico da Inspeção de Canteiro */}
                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.inspecaoCanteiro?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      inspecaoCanteiro: {
                        ...prev.inspecaoCanteiro!,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de inspeção de canteiro serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Desvios de Segurança */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <AlertTriangle size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Desvios de Segurança
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagens automáticas e fotos no WhatsApp quando um novo desvio de segurança for registrado na obra pelo Técnico de Segurança.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        desviosSeguranca: {
                          enabled: !(prev.desviosSeguranca?.enabled ?? true),
                          specificGroupId: prev.desviosSeguranca?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.desviosSeguranca?.enabled ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.desviosSeguranca?.enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Desvios de Segurança</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.desviosSeguranca?.enabled ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.desviosSeguranca?.enabled ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.desviosSeguranca?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      desviosSeguranca: {
                        enabled: prev.desviosSeguranca?.enabled ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os desvios de segurança registrados serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363409913606942@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Campanhas de Segurança */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Megaphone size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Campanhas de Segurança (Mensal)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Disparo automático no grupo no dia 01 de cada mês com o tema de conscientização de segurança do trabalho e arte oficial.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        campanhasSeguranca: {
                          enabled: !(prev.campanhasSeguranca?.enabled ?? true),
                          specificGroupId: prev.campanhasSeguranca?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.campanhasSeguranca?.enabled ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.campanhasSeguranca?.enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Campanhas de Segurança</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.campanhasSeguranca?.enabled ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.campanhasSeguranca?.enabled ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.campanhasSeguranca?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      campanhasSeguranca: {
                        enabled: prev.campanhasSeguranca?.enabled ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, as campanhas mensais de segurança serão enviadas para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações da Matriz de Responsabilidades */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Shield size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações da Matriz de Responsabilidades
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Disparos automáticos no WhatsApp para acompanhamento das metas de segurança: lembrete de fim de mês (10 dias), fechamento oficial com parabenização e orientação (dia 01), e acompanhamento semanal (toda quinta-feira).
              </p>

              <div className="space-y-6">
                <div className={`p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          matrizResponsabilidade: {
                            ...prev.matrizResponsabilidade,
                            enabled: !(prev.matrizResponsabilidade?.enabled ?? true),
                            enabled_dia_1: prev.matrizResponsabilidade?.enabled_dia_1 ?? true,
                            enabled_quinta_feira: prev.matrizResponsabilidade?.enabled_quinta_feira ?? true,
                            specificGroupId: prev.matrizResponsabilidade?.specificGroupId || ''
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.matrizResponsabilidade?.enabled ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.matrizResponsabilidade?.enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <div>
                        <h4 className="font-semibold text-sm">Lembrete de Final de Mês (Faltando 10 dias)</h4>
                        <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                          Disparo automático faltando 10 dias para acabar o mês com resumo de quem já concluiu e quem falta concluir.
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.matrizResponsabilidade?.enabled ?? true) ? (isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                      {(whatsappSettings.matrizResponsabilidade?.enabled ?? true) ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  {/* Sub-opções: Fechamento Dia 1 e Acompanhamento Toda Quinta */}
                  <div className="mt-4 pt-4 border-t border-white/5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Dia 1 */}
                    <div className={`flex items-center justify-between p-3 rounded-lg ${isDark ? 'bg-white/5' : 'bg-white'}`}>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                            ...prev,
                            matrizResponsabilidade: {
                              ...prev.matrizResponsabilidade,
                              enabled: prev.matrizResponsabilidade?.enabled ?? true,
                              enabled_dia_1: !(prev.matrizResponsabilidade?.enabled_dia_1 ?? true),
                              enabled_quinta_feira: prev.matrizResponsabilidade?.enabled_quinta_feira ?? true,
                              specificGroupId: prev.matrizResponsabilidade?.specificGroupId || ''
                            }
                          }))}
                          disabled={isWhatsappLocked}
                          className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${(whatsappSettings.matrizResponsabilidade?.enabled_dia_1 ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.matrizResponsabilidade?.enabled_dia_1 ?? true) ? 'translate-x-4' : 'translate-x-0'}`} />
                        </button>
                        <div>
                          <p className="text-xs font-semibold">Fechamento Mês Anterior (Dia 1º)</p>
                          <p className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                            Parabeniza concluintes e orienta os pendentes.
                          </p>
                        </div>
                      </div>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${(whatsappSettings.matrizResponsabilidade?.enabled_dia_1 ?? true) ? (isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                        {(whatsappSettings.matrizResponsabilidade?.enabled_dia_1 ?? true) ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>

                    {/* Toda Quinta-feira */}
                    <div className={`flex items-center justify-between p-3 rounded-lg ${isDark ? 'bg-white/5' : 'bg-white'}`}>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                            ...prev,
                            matrizResponsabilidade: {
                              ...prev.matrizResponsabilidade,
                              enabled: prev.matrizResponsabilidade?.enabled ?? true,
                              enabled_dia_1: prev.matrizResponsabilidade?.enabled_dia_1 ?? true,
                              enabled_quinta_feira: !(prev.matrizResponsabilidade?.enabled_quinta_feira ?? true),
                              specificGroupId: prev.matrizResponsabilidade?.specificGroupId || ''
                            }
                          }))}
                          disabled={isWhatsappLocked}
                          className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${(whatsappSettings.matrizResponsabilidade?.enabled_quinta_feira ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.matrizResponsabilidade?.enabled_quinta_feira ?? true) ? 'translate-x-4' : 'translate-x-0'}`} />
                        </button>
                        <div>
                          <p className="text-xs font-semibold">Acompanhamento Semanal (Quinta)</p>
                          <p className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                            Status semanal de quem já concluiu e quem falta.
                          </p>
                        </div>
                      </div>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${(whatsappSettings.matrizResponsabilidade?.enabled_quinta_feira ?? true) ? (isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                        {(whatsappSettings.matrizResponsabilidade?.enabled_quinta_feira ?? true) ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.matrizResponsabilidade?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      matrizResponsabilidade: {
                        ...prev.matrizResponsabilidade,
                        enabled: prev.matrizResponsabilidade?.enabled ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os relatórios da matriz serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363374999567363@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Análise de Risco */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <ShieldAlert size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Análise de Risco
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Disparo automático no WhatsApp quando faltar 5 dias para vencer e no dia do vencimento da Análise de Risco.
              </p>

              <div className="space-y-6">
                <div className={`p-4 rounded-xl border space-y-4 ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-sm block">Notificar faltando 5 dias para vencer</span>
                      <span className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>Avisa com antecedência para emissão da nova análise</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          analiseRisco: {
                            ...prev.analiseRisco!,
                            enabled_5_dias: !(prev.analiseRisco?.enabled_5_dias ?? true)
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.analiseRisco?.enabled_5_dias ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.analiseRisco?.enabled_5_dias ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.analiseRisco?.enabled_5_dias ?? true) ? (isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                        {(whatsappSettings.analiseRisco?.enabled_5_dias ?? true) ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/5">
                    <div>
                      <span className="font-semibold text-sm block">Notificar no dia do vencimento</span>
                      <span className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>Alerta de encerramento da validade no próprio dia</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                          ...prev,
                          analiseRisco: {
                            ...prev.analiseRisco!,
                            enabled_dia_vencimento: !(prev.analiseRisco?.enabled_dia_vencimento ?? true)
                          }
                        }))}
                        disabled={isWhatsappLocked}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.analiseRisco?.enabled_dia_vencimento ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.analiseRisco?.enabled_dia_vencimento ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                      <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.analiseRisco?.enabled_dia_vencimento ?? true) ? (isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                        {(whatsappSettings.analiseRisco?.enabled_dia_vencimento ?? true) ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.analiseRisco?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      analiseRisco: {
                        enabled_5_dias: prev.analiseRisco?.enabled_5_dias ?? true,
                        enabled_dia_vencimento: prev.analiseRisco?.enabled_dia_vencimento ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de Análise de Risco serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363374999567363@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Vistorias de Equipamentos (20 Dias e 1 Dia Antes) */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Wrench size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Vistorias de Equipamentos (20 Dias e 1 Dia Antes)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia alertas automáticos no WhatsApp quando vistorias, laudos mecânicos, planos de manutenção ou laudos de opacidade estiverem a 20 dias do vencimento ou quando faltar apenas 1 dia (amanhã).
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        vistoriasEquipamentos: {
                          ...prev.vistoriasEquipamentos,
                          enabled_20_dias: !(prev.vistoriasEquipamentos?.enabled_20_dias ?? true),
                          enabled_1_dia: prev.vistoriasEquipamentos?.enabled_1_dia ?? true,
                          specificGroupId: prev.vistoriasEquipamentos?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.vistoriasEquipamentos?.enabled_20_dias ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.vistoriasEquipamentos?.enabled_20_dias ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Alerta de Vistorias em 20 Dias</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.vistoriasEquipamentos?.enabled_20_dias ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.vistoriasEquipamentos?.enabled_20_dias ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        vistoriasEquipamentos: {
                          ...prev.vistoriasEquipamentos,
                          enabled_20_dias: prev.vistoriasEquipamentos?.enabled_20_dias ?? true,
                          enabled_1_dia: !(prev.vistoriasEquipamentos?.enabled_1_dia ?? true),
                          specificGroupId: prev.vistoriasEquipamentos?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.vistoriasEquipamentos?.enabled_1_dia ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.vistoriasEquipamentos?.enabled_1_dia ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Alerta de Vistorias em 1 Dia Antes (Urgente)</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.vistoriasEquipamentos?.enabled_1_dia ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.vistoriasEquipamentos?.enabled_1_dia ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.vistoriasEquipamentos?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      vistoriasEquipamentos: {
                        enabled_20_dias: prev.vistoriasEquipamentos?.enabled_20_dias ?? true,
                        enabled_1_dia: prev.vistoriasEquipamentos?.enabled_1_dia ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os alertas de vistorias a vencer serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Notificações de Virada da Cor do Mês (Ferramentas) */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <Palette size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Notificações de Virada da Cor do Mês (Ferramentas)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Envia mensagem automática no dia 01 de cada mês informando a nova cor de inspeção válida, a cor anterior proibida e reforçando a troca de etiquetas e os checklists das ferramentas.
              </p>

              <div className="space-y-6">
                <div className={`flex items-center justify-between p-4 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => !isWhatsappLocked && setWhatsappSettings(prev => ({
                        ...prev,
                        viradaCorDoMes: {
                          enabled: !(prev.viradaCorDoMes?.enabled ?? true),
                          specificGroupId: prev.viradaCorDoMes?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.viradaCorDoMes?.enabled ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.viradaCorDoMes?.enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <span className="font-semibold text-sm">Ativar envio de Virada da Cor do Mês</span>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.viradaCorDoMes?.enabled ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.viradaCorDoMes?.enabled ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <WhatsappGroupIdField
                    value={whatsappSettings.viradaCorDoMes?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      viradaCorDoMes: {
                        enabled: prev.viradaCorDoMes?.enabled ?? true,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Quando preenchido, os avisos de virada de cor serão enviados para este grupo específico em vez do grupo padrão configurado acima."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>

              {/* Alerta de Horímetro e Manutenção do Gerador */}
              <div className="space-y-4 pt-6 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setWhatsappSettings(prev => ({
                        ...prev,
                        geradorManutencao: {
                          enabled: !(prev.geradorManutencao?.enabled ?? true),
                          alertHours: prev.geradorManutencao?.alertHours ?? 20,
                          specificGroupId: prev.geradorManutencao?.specificGroupId || ''
                        }
                      }))}
                      disabled={isWhatsappLocked}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${(whatsappSettings.geradorManutencao?.enabled ?? true) ? 'bg-[#D6A72B]' : isDark ? 'bg-white/20' : 'bg-gray-300'} ${isWhatsappLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${(whatsappSettings.geradorManutencao?.enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                    </button>
                    <div>
                      <span className="font-semibold text-sm">Alerta de Manutenção do Gerador por Horímetro</span>
                      <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                        Dispara notificação no WhatsApp quando faltar {whatsappSettings.geradorManutencao?.alertHours ?? 20} horas ou menos para o próximo horímetro de manutenção.
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full font-medium ${(whatsappSettings.geradorManutencao?.enabled ?? true) ? (isDark ? 'bg-white/10 text-[#1c1d21] dark:text-white' : 'bg-black/5 text-black') : (isDark ? 'bg-white/5 text-gray-500' : 'bg-black/5 text-gray-400')}`}>
                    {(whatsappSettings.geradorManutencao?.enabled ?? true) ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <div className={`p-6 rounded-xl border space-y-4 ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <label className="text-sm font-medium">
                      Horas de Antecedência do Alerta:
                      <span className={`block text-xs font-normal ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                        Disparar aviso no grupo quando faltarem estas horas para a revisão.
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="200"
                        value={whatsappSettings.geradorManutencao?.alertHours ?? 20}
                        onChange={e => {
                          const val = Math.max(1, parseInt(e.target.value) || 20)
                          setWhatsappSettings(prev => ({
                            ...prev,
                            geradorManutencao: {
                              enabled: prev.geradorManutencao?.enabled ?? true,
                              specificGroupId: prev.geradorManutencao?.specificGroupId || '',
                              alertHours: val
                            }
                          }))
                        }}
                        disabled={isWhatsappLocked}
                        className={`w-24 px-3 py-2 rounded-lg border text-sm font-bold text-center ${isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-white border-gray-300 text-gray-900'}`}
                      />
                      <span className="text-xs opacity-70">horas</span>
                    </div>
                  </div>

                  <WhatsappGroupIdField
                    value={whatsappSettings.geradorManutencao?.specificGroupId || ''}
                    onChange={val => setWhatsappSettings(prev => ({
                      ...prev,
                      geradorManutencao: {
                        enabled: prev.geradorManutencao?.enabled ?? true,
                        alertHours: prev.geradorManutencao?.alertHours ?? 20,
                        specificGroupId: val
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    helpText="Grupo específico para receber os avisos preventivos de horímetro do Gerador (deixe em branco para usar o grupo padrão)."
                    recommendedGroupId="120363408136247156@g.us"
                  />
                </div>
              </div>
            </div>

            {/* Nova Seção: Modelos de Mensagens (Templates) */}
            <div className="mt-12 pt-8 border-t border-white/10">
              <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
                <MessageCircle size={22} className={isDark ? "text-gray-100" : "text-gray-800"} />
                Modelos de Mensagens (Templates)
              </h2>
              <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Personalize os textos que serão enviados automaticamente pelo sistema para o WhatsApp.
              </p>

              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'ddsHoje', label: 'DDS Hoje' },
                    { key: 'ddsAmanha', label: 'DDS Amanhã' },
                    { key: 'lembreteHoje', label: 'Lembrete' },
                    { key: 'lembreteAmanha', label: 'Aviso Prévio (Lembrete)' },
                    { key: 'listaPresenca', label: 'Lista de Presença' },
                    { key: 'requisicaoEpi', label: 'Requisição Almoxarifado' },
                    { key: 'anomaliaRegistrada', label: 'Alerta de Anomalia' },
                    { key: 'anomaliaCorrigida', label: 'Anomalia Corrigida' },
                    { key: 'statusAlterado', label: 'Status Alterado (Equipamentos)' },
                    { key: 'fimJornadaApp', label: 'Fim de Jornada (App)' },
                    { key: 'inicioJornadaApp', label: 'Início de Jornada (App)' },
                    { key: 'equipamentoEntrada', label: 'Entrada de Equipamento' },
                    { key: 'equipamentoSaida', label: 'Saída de Equipamento' },
                    { key: 'pedidoCompraGrupo', label: 'Pedido de Compra (Grupo)' },
                    { key: 'pedidoCompraIndividual', label: 'Pedido de Compra (Individual)' },
                    { key: 'pedidoCompraAtrasado', label: 'Pedido de Compra em Atraso' },
                    { key: 'asoVencendo', label: 'ASO Vencendo' },
                    { key: 'relatorioDiarioEquipamentos', label: 'Relatório Equipamentos' },
                    { key: 'estoqueMinimo', label: 'Estoque Mínimo' },
                    { key: 'estoqueAlteracao', label: 'Alteração de Estoque' },
                    { key: 'inspecaoCanteiroAgendada', label: 'Inspeção Canteiro (Agendada)' },
                    { key: 'inspecaoCanteiroDia', label: 'Inspeção Canteiro (Dia às 07h)' },
                    { key: 'inspecaoCanteiroCorrecao', label: 'Inspeção Canteiro (Correção)' },
                    { key: 'desvioRegistrado', label: 'Desvio de Segurança (Abertura)' },
                    { key: 'desvioCorrigido', label: 'Desvio de Segurança (Correção)' },
                    { key: 'campanhaSegurancaMes', label: 'Campanha de Segurança (Mês)' },
                    { key: 'matrizResponsabilidadeLembrete', label: 'Matriz Responsabilidades (10 Dias)' },
                    { key: 'matrizFechamentoMesAnterior', label: 'Matriz - Fechamento Mês Anterior (Dia 1)' },
                    { key: 'matrizAcompanhamentoQuintaFeira', label: 'Matriz - Acompanhamento Semanal (Quinta)' },
                    { key: 'analiseRiscoVencendo5Dias', label: 'Análise de Risco (5 Dias)' },
                    { key: 'analiseRiscoVencendoHoje', label: 'Análise de Risco (Hoje)' },
                    { key: 'vistoriaEquipamentoVencendo20Dias', label: 'Vistoria Equipamento (Dias Restantes)' },
                    { key: 'vistoriaEquipamentoVencendo1Dia', label: 'Vistoria Equipamento (1 Dia Antes)' },
                    { key: 'viradaCorDoMesFerramentas', label: 'Virada Cor do Mês (Ferramentas)' },
                    { key: 'geradorHorimetroManutencao', label: 'Horímetro Gerador (Manutenção)' },
                    { key: 'equipamentoMobilizado', label: 'Equipamento Mobilizado (Novo)' },
                    { key: 'equipamentoDesmobilizado', label: 'Equipamento Desmobilizado' },
                    { key: 'equipamentoQuebrado', label: 'Equipamento Quebrado' },
                    { key: 'equipamentoEmprestado', label: 'Equipamento Emprestado' },
                    { key: 'estoqueTransferencia', label: 'Transferência de Estoque' }
                  ].map(t => (
                    <button
                      key={t.key}
                      onClick={() => setSelectedTemplate(t.key as any)}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${selectedTemplate === t.key ? 'bg-[#D6A72B] text-[#1c1d21] dark:text-white' : isDark ? 'bg-white/5 text-gray-300 hover:bg-white/10' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
                  <textarea
                    value={whatsappSettings.messageTemplates?.[selectedTemplate] || ''}
                    onChange={e => setWhatsappSettings(prev => ({
                      ...prev,
                      messageTemplates: {
                        ...prev.messageTemplates!,
                        [selectedTemplate]: e.target.value
                      }
                    }))}
                    disabled={isWhatsappLocked}
                    className={`w-full h-48 px-4 py-3 rounded-lg border outline-none transition-colors text-sm resize-y ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-white border-gray-300 focus:border-[#D6A72B]'} ${isWhatsappLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                    placeholder="Digite o modelo da mensagem..."
                  />
                  <div className={`mt-4 text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                    <strong>Variáveis disponíveis:</strong><br />
                    {selectedTemplate.startsWith('dds') && '{palestrante}, {data}, {tema}'}
                    {selectedTemplate.startsWith('lembrete') && '{titulo}, {descricao}, {data}, {hora}, {horario}, {responsaveis}, {criador}'}
                    {selectedTemplate === 'listaPresenca' && '{data}, {area}, {presentes}, {ausentes}, {total}, {lista_nomes}, {resumo}'}
                    {selectedTemplate === 'requisicaoEpi' && '{data}, {nome}, {cargo}, {matricula}, {motivo}, {autorizador}, {matricula_autorizador}, {itens}, {observacao_estoque}'}
                    {selectedTemplate === 'anomaliaRegistrada' && '{hora}, {equipamento}, {tag}, {placa}, {anomalia}, {descricao}, {motorista}'}
                    {selectedTemplate === 'anomaliaCorrigida' && '{hora}, {equipamento}, {tag}, {placa}, {anomalia}, {motorista}'}
                    {selectedTemplate === 'statusAlterado' && '{hora}, {equipamento}, {tag}, {placa}, {status}, {motorista}'}
                    {selectedTemplate === 'fimJornadaApp' && '{equipamento}, {motorista}, {ajudante}, {data}, {km}, {horimetro}'}
                    {selectedTemplate === 'inicioJornadaApp' && '{hora}, {data}, {equipamento}, {tag}, {placa}, {motorista}, {ajudante}, {km}, {horimetro}, {combustivel}'}
                    {selectedTemplate === 'equipamentoEntrada' && '{hora}, {equipamento}, {tag}, {placa}, {motorista}'}
                    {selectedTemplate === 'equipamentoSaida' && '{hora}, {equipamento}, {tag}, {placa}, {motivo}, {motorista}'}
                    {selectedTemplate === 'pedidoCompraAtrasado' ? '{numero_pedido}, {status}, {prioridade}, {data_esperada}, {dias_atraso}, {requisitante}, {responsaveis}, {observacoes}, {itens}' : (selectedTemplate.startsWith('pedidoCompra') && '{numero_pedido}, {requisitante}, {responsaveis}, {data_esperada}, {prioridade}, {observacoes}, {itens}')}
                    {selectedTemplate === 'asoVencendo' && '{data_aviso}, {dias_vencendo}, {nome}, {cargo}, {matricula}, {tipo_aso}, {data_validade}'}
                    {selectedTemplate === 'relatorioDiarioEquipamentos' && '{data}, {hora}, {quantidade_operando}, {quantidade_manutencao}, {lista_manutencao}'}
                    {selectedTemplate === 'estoqueMinimo' && '{produto}, {codigo}, {localizacao}, {quantidade_atual}, {estoque_minimo}, {unidade}'}
                    {selectedTemplate === 'estoqueAlteracao' && '{responsavel}, {produto}, {codigo}, {quantidade_anterior}, {nova_quantidade}, {unidade}, {diferenca}'}
                    {selectedTemplate === 'inspecaoCanteiroAgendada' && '{data_inspecao}, {prazo}, {local}, {responsavel}, {turno}, {area}, {total_pontos}, {lista_itens}'}
                    {selectedTemplate === 'inspecaoCanteiroDia' && '{data_inspecao}, {local}, {responsavel}, {turno}, {area}, {total_pontos}, {total_corrigidos}, {total_pendentes}, {lista_pendencias}'}
                    {selectedTemplate === 'inspecaoCanteiroCorrecao' && '{titulo_item}, {categoria}, {prioridade}, {local}, {prazo}, {o_que_foi_feito}, {usuario}, {data_correcao}, {total_corrigidos}, {total_pontos}, {porcentagem}'}
                    {selectedTemplate === 'desvioRegistrado' && '{titulo}, {descricao}, {prioridade}, {risco}, {gravidade}, {categoria}, {local}, {area}, {tecnico}, {responsaveis}, {empresa}, {previsao}, {sugestao}'}
                    {selectedTemplate === 'desvioCorrigido' && '{titulo}, {descricao}, {prioridade}, {risco}, {gravidade}, {categoria}, {local}, {area}, {correcao}, {usuario}, {data_correcao}, {tecnico}, {responsaveis}, {empresa}'}
                    {selectedTemplate === 'campanhaSegurancaMes' && '{mes_nome}, {campanha_nome}, {tema}, {descricao}, {frase}'}
                    {selectedTemplate === 'matrizResponsabilidadeLembrete' && '{mes_nome}, {ano}, {dias_restantes}, {total_cargos}, {cargos_concluidos}, {cargos_pendentes}, {lista_concluidos}, {lista_pendentes}'}
                    {selectedTemplate === 'matrizFechamentoMesAnterior' && '{mes_anterior_nome}, {ano}, {mes_atual_nome}, {total_cargos}, {cargos_concluidos}, {cargos_pendentes}, {lista_concluidos}, {lista_pendentes}'}
                    {selectedTemplate === 'matrizAcompanhamentoQuintaFeira' && '{mes_nome}, {ano}, {data}, {total_cargos}, {cargos_concluidos}, {cargos_pendentes}, {lista_concluidos}, {lista_pendentes}'}
                    {selectedTemplate.startsWith('analiseRisco') && '{titulo}, {local}, {data_validade}, {dias_restantes}'}
                    {(selectedTemplate === 'vistoriaEquipamentoVencendo20Dias' || selectedTemplate === 'vistoriaEquipamentoVencendo1Dia') && '{equipamento}, {placa_tag}, {tipo_vistoria}, {data_vencimento}, {dias_restantes}'}
                    {selectedTemplate === 'viradaCorDoMesFerramentas' && '{mes_nome}, {ano}, {cor_atual}, {cor_anterior_proibida}'}
                    {selectedTemplate === 'geradorHorimetroManutencao' && '{equipamento}, {tag}, {horimetro_atual}, {proximo_horimetro}, {horas_restantes}, {data_hora}, {responsavel}'}
                    {selectedTemplate === 'equipamentoMobilizado' && '{equipamento}, {tag}, {categoria}, {tipo}, {data_mobilizacao}, {data_hora}, {responsavel}, {observacoes}'}
                    {selectedTemplate === 'equipamentoDesmobilizado' && '{equipamento}, {tag}, {categoria}, {tipo}, {data_desmobilizacao}, {data_hora}, {responsavel}, {motivo}, {observacoes}'}
                    {selectedTemplate === 'equipamentoQuebrado' && '{equipamento}, {tag}, {categoria}, {motivo}, {data_hora}, {responsavel}, {observacoes}'}
                    {selectedTemplate === 'equipamentoEmprestado' && '{equipamento}, {tag}, {categoria}, {empresa}, {data_hora}, {responsavel}, {observacoes}'}
                    {selectedTemplate === 'estoqueTransferencia' && '{produto}, {codigo}, {categoria}, {quantidade}, {unidade}, {ambiente_origem}, {ambiente_destino}, {saldo_origem}, {saldo_destino}, {data_hora}, {responsavel}, {observacoes}'}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-8 border-t border-white/5 flex flex-col md:flex-row gap-3">
              {isWhatsappLocked ? (
                <button 
                  onClick={() => setUnlockCodeModal(true)}
                  className="flex items-center justify-center gap-2 w-full md:w-auto px-8 py-3 bg-gray-500 hover:bg-gray-600 text-[#1c1d21] dark:text-white font-bold rounded-xl transition-colors"
                >
                  <Unlock size={18} />
                  Editar Configurações
                </button>
              ) : (
                <button 
                  onClick={handleSaveWhatsapp}
                  disabled={savingWhatsapp}
                  className="flex items-center justify-center gap-2 w-full md:w-auto px-8 py-3 bg-[#25D366] hover:bg-[#1DA851] text-white font-bold rounded-xl transition-colors disabled:opacity-50"
                >
                  <Save size={18} />
                  {savingWhatsapp ? 'Salvando...' : 'Salvar Configurações'}
                </button>
              )}
              
              <button 
                onClick={() => setTestApiModal(true)}
                className={`flex items-center justify-center gap-2 w-full md:w-auto px-8 py-3 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl transition-colors ${!isWhatsappLocked && !whatsappSettings.url ? 'opacity-50 cursor-not-allowed' : ''}`}
                disabled={!isWhatsappLocked && !whatsappSettings.url}
              >
                <MessageCircle size={18} />
                Testar W-API
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'ambientes' && (
        <div className={`rounded-2xl p-6 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-gray-200 dark:border-white/5">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center border border-emerald-500/20">
                  <MapPin size={22} />
                </div>
                <div>
                  <h2 className="text-xl font-bold">Controle de Acesso por Ambiente</h2>
                  <p className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                    Defina quem pode acessar cada unidade. Ambientes não autorizados ficam bloqueados com cadeado para o usuário.
                  </p>
                </div>
              </div>
            </div>

            <button
              onClick={handleSaveAllEnvAccess}
              disabled={savingEnvAccess}
              className="flex items-center justify-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition-all shadow-md hover:shadow-emerald-600/20 disabled:opacity-50"
            >
              <Save size={18} />
              {savingEnvAccess ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>

          {/* Cards de Seleção do Ambiente */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
            {AVAILABLE_ENVIRONMENTS.map(env => {
              const isSelected = selectedEnvForManagement === env.id
              const allowedUsersCount = users.filter(u => {
                if (isAdmin(u.name, u.role)) return true
                const userEnvs = envAccessMap[u.id] !== undefined ? envAccessMap[u.id] : ['barcarena']
                return userEnvs.includes(env.id)
              }).length

              return (
                <button
                  key={env.id}
                  onClick={() => setSelectedEnvForManagement(env.id)}
                  className={`relative p-5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? isDark
                        ? 'bg-emerald-500/10 border-emerald-500/50 shadow-[0_0_25px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/50'
                        : 'bg-emerald-50/80 border-emerald-400 shadow-sm ring-1 ring-emerald-400'
                      : isDark
                        ? 'bg-white/5 border-white/5 hover:border-white/20'
                        : 'bg-gray-50 border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        isSelected 
                          ? 'bg-emerald-500 text-white' 
                          : isDark ? 'bg-white/10 text-gray-300' : 'bg-gray-200 text-gray-700'
                      }`}>
                        <Building2 size={20} />
                      </div>
                      <div>
                        <h3 className="font-bold text-base flex items-center gap-2">
                          {env.name}
                          {isSelected && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                              Ativo
                            </span>
                          )}
                        </h3>
                        {env.contract && (
                          <span className={`text-xs ${isDark ? 'text-amber-400' : 'text-amber-700'} font-medium`}>
                            {env.contract}
                          </span>
                        )}
                      </div>
                    </div>

                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                      isSelected
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                        : isDark ? 'bg-white/5 text-gray-400 border-white/10' : 'bg-gray-200 text-gray-600 border-gray-300'
                    }`}>
                      {allowedUsersCount} de {users.length} usuários
                    </span>
                  </div>

                  <p className={`text-xs mt-3 line-clamp-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    {env.description}
                  </p>
                </button>
              )
            })}
          </div>

          {/* Subheader & Controls for Selected Environment */}
          {(() => {
            const currentEnvObj = AVAILABLE_ENVIRONMENTS.find(e => e.id === selectedEnvForManagement) || AVAILABLE_ENVIRONMENTS[0]
            
            const filteredEnvUsers = users.filter(u => {
              if (!envSearchTerm.trim()) return true
              const term = envSearchTerm.toLowerCase()
              return u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term) || u.role.toLowerCase().includes(term)
            })

            return (
              <div className="mt-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
                  <div>
                    <h3 className="text-base font-bold flex items-center gap-2">
                      <span>Gerenciar permissões para:</span>
                      <span className="text-emerald-500 underline decoration-emerald-500/50 underline-offset-4">
                        {currentEnvObj.name}
                      </span>
                    </h3>
                    <p className={`text-xs mt-0.5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      Alterne os botões para conceder ou revogar o acesso imediato de cada colaborador a esta unidade.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleSelectAllForEnv(selectedEnvForManagement)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                        isDark ? 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10' : 'bg-gray-100 border-gray-200 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <CheckCheck size={14} className="text-emerald-500" />
                      Liberar Todos
                    </button>
                    <button
                      onClick={() => handleDeselectAllForEnv(selectedEnvForManagement)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                        isDark ? 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10' : 'bg-gray-100 border-gray-200 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <X size={14} className="text-red-500" />
                      Bloquear Todos
                    </button>
                  </div>
                </div>

                {/* Filtro de Usuários */}
                <div className="mb-4">
                  <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border max-w-md ${
                    isDark ? 'bg-[#0a0a0c] border-white/10 focus-within:border-emerald-500' : 'bg-gray-50 border-gray-200 focus-within:border-emerald-500'
                  }`}>
                    <Search size={16} className="text-gray-400" />
                    <input
                      type="text"
                      placeholder="Filtrar por nome, email ou cargo..."
                      value={envSearchTerm}
                      onChange={e => setEnvSearchTerm(e.target.value)}
                      className="bg-transparent outline-none text-sm w-full"
                    />
                  </div>
                </div>

                {/* Tabela de Usuários com switches modernos */}
                <div className={`rounded-xl border overflow-hidden ${isDark ? 'border-white/5' : 'border-black/5'}`}>
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className={`text-xs uppercase bg-black/5 dark:bg-white/5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      <tr>
                        <th className="px-6 py-3.5 font-medium">Usuário</th>
                        <th className="px-6 py-3.5 font-medium">Contato</th>
                        <th className="px-6 py-3.5 font-medium">Cargo</th>
                        <th className="px-6 py-3.5 font-medium text-center">Acesso ao Ambiente</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                      {filteredEnvUsers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-6 py-8 text-center text-gray-500">
                            Nenhum usuário encontrado no filtro.
                          </td>
                        </tr>
                      ) : (
                        filteredEnvUsers.map(user => {
                          const isUserAdmin = isAdmin(user.name, user.role)
                          const userEnvs = envAccessMap[user.id] !== undefined
                            ? envAccessMap[user.id]
                            : ['barcarena']
                          const hasAccess = isUserAdmin || userEnvs.includes(selectedEnvForManagement)

                          return (
                            <tr key={user.id} className={`${isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} transition-colors`}>
                              <td className="px-6 py-3.5">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                                    {user.avatar_url ? (
                                      <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                      <UserIcon size={18} className="text-[#5f6472] dark:text-gray-400" />
                                    )}
                                  </div>
                                  <div>
                                    <div className="font-semibold text-sm">{user.name}</div>
                                    <div className="text-xs text-gray-400 truncate max-w-[200px]" title={user.id}>
                                      ID: {user.id.slice(0, 8)}...
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="px-6 py-3.5 text-gray-600 dark:text-gray-300 text-xs">
                                {user.email}
                              </td>

                              <td className="px-6 py-3.5">
                                <span className={`px-2.5 py-1 text-[11px] font-bold rounded-full ${
                                  isUserAdmin ? 'bg-yellow-500/20 text-[#D6A72B]' : 'bg-blue-500/10 text-blue-500 dark:text-blue-400'
                                }`}>
                                  {user.role || 'Membro'}
                                </span>
                              </td>

                              <td className="px-6 py-3.5 text-center">
                                {isUserAdmin ? (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-yellow-500/15 text-amber-500 border border-yellow-500/25">
                                    <Shield size={13} />
                                    Acesso Total (Admin)
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => handleToggleUserEnvAccess(user.id, selectedEnvForManagement)}
                                    className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                      hasAccess
                                        ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/25'
                                        : 'bg-red-500/10 text-red-500 border-red-500/25 hover:bg-red-500/20'
                                    }`}
                                  >
                                    {hasAccess ? (
                                      <>
                                        <CheckCircle2 size={15} />
                                        Liberado
                                      </>
                                    ) : (
                                      <>
                                        <Lock size={15} />
                                        Bloqueado
                                      </>
                                    )}
                                  </button>
                                )}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {activeTab === 'permissions' && (
        <div className={`rounded-2xl p-1 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <div className="p-4 border-b border-gray-200 dark:border-white/5 flex flex-col md:flex-row gap-4 justify-between items-center">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Lock className="text-indigo-500" size={20} />
              Controle de Acesso por Usuário
            </h2>
            <button
              onClick={handleSavePermissions}
              disabled={savingPermissions}
              className="flex items-center justify-center gap-2 px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition-colors disabled:opacity-50"
            >
              <Save size={18} />
              {savingPermissions ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
          
          <div className="p-4 overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap min-w-max border-collapse">
              <thead className={`text-xs uppercase bg-black/5 dark:bg-white/5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                <tr>
                  <th className="px-4 py-4 font-medium sticky left-0 z-10 bg-inherit shadow-[1px_0_0_0_rgba(0,0,0,0.1)] dark:shadow-[1px_0_0_0_rgba(255,255,255,0.1)]">Usuário</th>
                  {MODULES.map(mod => (
                    <th key={mod.id} className="px-4 py-4 font-medium text-center">{mod.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                {users.map(user => (
                  <tr key={user.id} className={`${isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'} transition-colors`}>
                    <td className={`px-4 py-4 sticky left-0 z-10 border-r ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-gray-100'}`}>
                      <div className="font-medium flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                          {user.avatar_url ? (
                            <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <UserIcon size={16} className="text-[#5f6472] dark:text-gray-400" />
                          )}
                        </div>
                        <div className="truncate w-32 md:w-48" title={user.name}>{user.name}</div>
                      </div>
                    </td>
                    {MODULES.map(mod => {
                      const level = permissions[user.id]?.[mod.id] || 'full';
                      return (
                        <td key={mod.id} className="px-4 py-2 text-center">
                          <select
                            value={level}
                            onChange={(e) => {
                              setPermissions(prev => ({
                                ...prev,
                                [user.id]: {
                                  ...(prev[user.id] || {}),
                                  [mod.id]: e.target.value as AccessLevel
                                }
                              }))
                            }}
                            className={`px-2 py-1.5 rounded-lg border outline-none text-xs font-semibold ${isDark ? 'bg-[#0a0a0c] border-white/10' : 'bg-gray-50 border-gray-200'} ${level === 'full' ? 'text-green-600 dark:text-green-400' : level === 'view_only' ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'}`}
                          >
                            <option value="full">Total</option>
                            <option value="view_only">Somente Ver</option>
                            <option value="hidden">Oculto</option>
                          </select>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'appearance' && (
        <div className={`rounded-2xl p-1 shadow-sm border ${isDark ? 'bg-[#15161A] border-white/5' : 'bg-white border-black/5'}`}>
          <div className="p-6">
            <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
              <Megaphone className="text-pink-500" size={24} />
              Personalização Global (CSS Background)
            </h2>
            <p className={`text-sm mb-6 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              Aqui você pode definir o estilo de fundo global usando código CSS. Pode ser uma cor sólida, um gradiente, ou uma URL de imagem.
            </p>

            <div className={`p-6 rounded-xl border ${isDark ? 'border-white/10 bg-black/20' : 'border-gray-200 bg-gray-50'}`}>
              
              {appearance.backgroundCss && appearance.backgroundCss.includes('url(') && (
                <div className="mb-6">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 mb-2">
                    <label className="text-sm font-semibold">Fundo Atualizado (Miniatura)</label>
                    <div className="flex items-center gap-3">
                      <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>Opacidade:</span>
                      <input 
                        type="range" 
                        min="0" max="100" 
                        value={appearance.opacity ?? 100} 
                        onChange={(e) => setAppearance(prev => ({ ...prev, opacity: Number(e.target.value) }))}
                        className="w-32 accent-pink-500 cursor-pointer"
                      />
                      <span className="text-xs font-bold w-8 text-right">{appearance.opacity ?? 100}%</span>
                    </div>
                  </div>
                  <div 
                    className="w-full h-40 md:h-64 rounded-xl border-2 border-dashed relative overflow-hidden shadow-inner flex items-center justify-center bg-black"
                    style={{ 
                      borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
                    }}
                  >
                    <div 
                      className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-200"
                      style={{ 
                        backgroundImage: appearance.backgroundCss,
                        opacity: (appearance.opacity ?? 100) / 100
                      }}
                    />
                    <span className="relative z-10 px-3 py-1 rounded bg-black/50 text-[#1c1d21] dark:text-white text-xs font-bold pointer-events-none backdrop-blur-sm">
                      Pré-visualização
                    </span>
                  </div>
                </div>
              )}

              {/* Sliders for Cards Opacity */}
              <div className="mb-6 mt-6 border-t border-white/10 pt-6">
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                  Opacidade dos Cards do Dashboard
                </h3>
                <p className={`text-xs mb-6 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  Ajuste a transparência dos cards principais do dashboard (exceto os que possuem cores fixas como "Em Operação").
                </p>
                <div className="flex flex-col gap-5">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
                    <label className="text-sm font-semibold">Opacidade - Tema Escuro (Neon)</label>
                    <div className="flex items-center gap-3">
                      <input 
                        type="range" 
                        min="0" max="100" 
                        value={appearance.darkCardOpacity ?? 35} 
                        onChange={(e) => setAppearance(prev => ({ ...prev, darkCardOpacity: Number(e.target.value) }))}
                        className="w-32 accent-pink-500 cursor-pointer"
                      />
                      <span className="text-xs font-bold w-8 text-right">{appearance.darkCardOpacity ?? 35}%</span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
                    <label className="text-sm font-semibold">Opacidade - Tema Claro (Glass)</label>
                    <div className="flex items-center gap-3">
                      <input 
                        type="range" 
                        min="0" max="100" 
                        value={appearance.lightCardOpacity ?? 75} 
                        onChange={(e) => setAppearance(prev => ({ ...prev, lightCardOpacity: Number(e.target.value) }))}
                        className="w-32 accent-pink-500 cursor-pointer"
                      />
                      <span className="text-xs font-bold w-8 text-right">{appearance.lightCardOpacity ?? 75}%</span>
                    </div>
                  </div>
                </div>

                {/* PREVIEW DA OPACIDADE */}
                {appearance.backgroundCss && (
                  <div className="mt-6">
                    <label className="text-sm font-semibold block mb-2">Pré-visualização do Card no {isDark ? 'Tema Escuro' : 'Tema Claro'}</label>
                    <div 
                      className="w-full h-40 md:h-64 rounded-xl border-2 border-dashed relative overflow-hidden shadow-inner flex items-center justify-center bg-black"
                      style={{ 
                        borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
                      }}
                    >
                      <div 
                        className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-200"
                        style={{ 
                          backgroundImage: appearance.backgroundCss,
                          opacity: (appearance.opacity ?? 100) / 100
                        }}
                      />
                      
                      <style>{`
                        .mock-preview-card {
                          background: ${isDark ? `rgba(0, 0, 0, ${(appearance.darkCardOpacity ?? 35) / 100})` : `rgba(255, 255, 255, ${(appearance.lightCardOpacity ?? 75) / 100})`} !important;
                        }
                      `}</style>
                      
                      {/* Renderiza o card mock com a classe correspondente ao tema */}
                      <div 
                        className={`mock-preview-card dashboard-card ${isDark ? "neon-card neon-yellow" : ""} p-6 w-64 h-32 flex flex-col justify-center items-center text-center shadow-2xl relative z-10`}
                      >
                        <span className={`text-lg font-bold ${isDark ? 'text-[#1c1d21] dark:text-white' : 'text-[#07173f]'}`}>Exemplo de Card</span>
                        <span className={`text-xs mt-2 ${isDark ? 'text-gray-300' : 'text-[#53698e]'}`}>Opacidade: {isDark ? (appearance.darkCardOpacity ?? 35) : (appearance.lightCardOpacity ?? 75)}%</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col md:flex-row gap-4 mb-4">
                <label className="relative flex-1 cursor-pointer">
                  <div className={`flex flex-col items-center justify-center h-32 px-4 py-3 rounded-xl border-2 border-dashed transition-colors ${isDark ? 'border-white/20 hover:border-pink-500 bg-[#0a0a0c]' : 'border-gray-300 hover:border-pink-500 bg-white'}`}>
                    <UploadCloud size={32} className={isDark ? "text-gray-400" : "text-gray-500"} />
                    <span className="mt-2 text-sm font-semibold">Fazer upload de nova imagem</span>
                    <span className={`text-xs mt-1 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>PNG, JPG ou WEBP</span>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleBackgroundUpload}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </label>

                <div className="flex flex-col gap-4 justify-center">
                  <button
                    onClick={handleResetBackground}
                    className={`flex items-center justify-center gap-2 px-6 py-3 rounded-xl border transition-colors font-semibold text-sm ${isDark ? 'border-white/20 hover:bg-white/10 text-[#1c1d21] dark:text-white' : 'border-gray-300 hover:bg-gray-100 text-gray-800'}`}
                  >
                    <RefreshCw size={18} />
                    Usar Fundo Padrão
                  </button>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  onClick={handleSaveAppearance}
                  disabled={savingAppearance}
                  className="flex items-center justify-center gap-2 w-full md:w-auto px-10 py-3 bg-pink-500 hover:bg-pink-600 text-white font-bold rounded-xl transition-colors disabled:opacity-50"
                >
                  <Save size={18} />
                  {savingAppearance ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unlock WhatsApp Modal via Portal */}
      {unlockCodeModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden p-6 my-auto max-h-[92vh] animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-blue-500/10 flex items-center justify-center mb-4">
                <Lock className="text-blue-500" size={32} />
              </div>
              <h2 className="text-xl font-bold mb-2">Desbloquear Edição</h2>
              <p className={`mb-6 text-sm ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Digite o código de autorização do administrador para editar as chaves da API.
              </p>
              
              <input
                type="password"
                placeholder="Código de 6 dígitos..."
                maxLength={6}
                value={unlockCodeInput}
                onChange={e => setUnlockCodeInput(e.target.value)}
                className={`w-full px-4 py-3 rounded-xl border outline-none text-center tracking-[0.5em] text-lg mb-6 transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-blue-500' : 'bg-gray-50 border-gray-200 focus:border-blue-500'}`}
                onKeyDown={e => e.key === 'Enter' && handleUnlockWhatsapp()}
              />

              <div className="flex gap-3 justify-center w-full">
                <button 
                  onClick={() => {
                    setUnlockCodeModal(false)
                    setUnlockCodeInput('')
                  }}
                  className="px-4 py-2 font-medium rounded-lg flex-1 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleUnlockWhatsapp}
                  disabled={unlockCodeInput.length !== 6}
                  className="px-6 py-2 font-bold text-white bg-blue-500 hover:bg-blue-600 flex-1 rounded-lg transition-colors disabled:opacity-50"
                >
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Edit Modal via Portal */}
      {editingUser && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-lg max-h-[92vh] my-auto flex flex-col rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            <div className={`px-6 py-4 border-b shrink-0 flex items-center justify-between ${isDark ? 'border-white/10' : 'border-gray-100'}`}>
              <div className="flex items-center gap-3 min-w-0">
                <Edit2 className="text-[#D6A72B] shrink-0" size={22} />
                <div className="min-w-0">
                  <h2 className="text-lg font-bold">Editar Usuário</h2>
                  <p className="text-xs text-gray-400 truncate max-w-[260px] sm:max-w-[340px]">{editingUser.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Nome Completo</label>
                <input 
                  type="text" 
                  value={editName} 
                  onChange={e => setEditName(e.target.value)}
                  className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-gray-50 border-gray-200 focus:border-[#D6A72B]'}`}
                />
              </div>
              
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Cargo / Permissão</label>
                <select
                  value={editRole}
                  onChange={e => setEditRole(e.target.value)}
                  className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors appearance-none ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-gray-50 border-gray-200 focus:border-[#D6A72B]'}`}
                >
                  <option value="" disabled hidden>Selecione um Cargo</option>
                  
                  <optgroup label="Acesso Administrativo">
                    <option value="Administrador">Administrador</option>
                    <option value="Diretor">Diretor</option>
                  </optgroup>
                  
                  <optgroup label="Cargos Comuns (Membro)">
                    {availableRoles.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </optgroup>
                </select>
                <p className={`text-xs mt-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  Selecione "Administrador" ou "Diretor" para promover o usuário e conceder acesso total ao sistema.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  Ambientes com Acesso Permitido
                </label>
                <div className="space-y-2">
                  {AVAILABLE_ENVIRONMENTS.map((env) => {
                    const isAllowed = editUserEnvAccess.includes(env.id);
                    return (
                      <label
                        key={env.id}
                        className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                          isAllowed
                            ? isDark
                              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                              : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : isDark
                              ? 'bg-white/5 border-white/10 text-gray-400'
                              : 'bg-gray-50 border-gray-200 text-gray-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isAllowed}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditUserEnvAccess([...editUserEnvAccess, env.id]);
                            } else {
                              setEditUserEnvAccess(editUserEnvAccess.filter((id) => id !== env.id));
                            }
                          }}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 accent-emerald-600 cursor-pointer"
                        />
                        <div className="flex-1">
                          <div className="font-semibold text-sm flex items-center gap-1.5">
                            {env.name}
                            {env.contract && (
                              <span className="text-[10px] opacity-75 font-normal">({env.contract})</span>
                            )}
                          </div>
                          <p className="text-xs opacity-75 mt-0.5">{env.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <p className={`text-xs mt-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  Ambientes não selecionados ficarão bloqueados com um cadeado para este usuário.
                </p>
              </div>
              
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Definir Nova Senha (Opcional)</label>
                <input
                  type="text"
                  value={editPassword}
                  onChange={e => setEditPassword(e.target.value)}
                  className={`w-full px-4 py-3 rounded-xl border outline-none transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#D6A72B]' : 'bg-gray-50 border-gray-200 focus:border-[#D6A72B]'}`}
                  placeholder="Digite nova senha ou deixe em branco"
                />
                <p className={`text-xs mt-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  Mínimo de 6 caracteres. Deixe em branco para manter a senha atual.
                </p>
              </div>

              <div className="pt-2 border-t border-gray-200 dark:border-white/10 space-y-3">
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">
                  <RefreshCw size={14} className="inline mr-1" />
                  Redefinição de Senha
                </label>

                {generatedTempPassword ? (
                  <div className={`p-4 rounded-xl border ${isDark ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'} space-y-2`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        Senha Temporária Gerada:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard) {
                            navigator.clipboard.writeText(generatedTempPassword)
                            setCopiedTempPassword(true)
                            toast.success('Senha copiada!')
                            setTimeout(() => setCopiedTempPassword(false), 2000)
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                      >
                        {copiedTempPassword ? <CheckCheck size={14} /> : <Copy size={14} />}
                        {copiedTempPassword ? 'Copiado!' : 'Copiar'}
                      </button>
                    </div>
                    <div className="font-mono text-base font-bold tracking-wider text-emerald-700 dark:text-emerald-300 bg-white/60 dark:bg-black/30 px-3 py-2 rounded-lg select-all border border-emerald-500/20">
                      {generatedTempPassword}
                    </div>
                    <p className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80">
                      Envie esta senha ao usuário. Ela já está ativa para login imediato.
                    </p>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={resettingPassword}
                    onClick={async () => {
                      if (!editingUser) return
                      setResettingPassword(true)
                      try {
                        const { data, error } = await supabase.rpc('admin_reset_user_password', {
                          target_user_id: editingUser.id
                        })
                        if (error) throw error
                        const tempPwd = data as string
                        if (tempPwd) {
                          setGeneratedTempPassword(tempPwd)
                          if (navigator.clipboard) {
                            await navigator.clipboard.writeText(tempPwd)
                            setCopiedTempPassword(true)
                            setTimeout(() => setCopiedTempPassword(false), 2500)
                          }
                          toast.success(`Senha temporária gerada: ${tempPwd} (copiada!)`, { duration: 6000 })
                        }
                      } catch (err: any) {
                        toast.error('Erro ao resetar senha: ' + err.message)
                      } finally {
                        setResettingPassword(false)
                      }
                    }}
                    className="px-3 py-2.5 rounded-xl border border-dashed border-orange-400 dark:border-orange-600 text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-500/10 transition-colors text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={resettingPassword ? 'animate-spin' : ''} />
                    {resettingPassword ? 'Gerando...' : 'Gerar Senha Temp.'}
                  </button>

                  <button
                    type="button"
                    disabled={sendingResetEmail}
                    onClick={async () => {
                      if (!editingUser?.email) return
                      setSendingResetEmail(true)
                      try {
                        const { error } = await supabase.auth.resetPasswordForEmail(editingUser.email, {
                          redirectTo: window.location.origin + '/',
                        })
                        if (error) throw error
                        toast.success(`Link de redefinição enviado para ${editingUser.email}!`)
                      } catch (err: any) {
                        toast.error('Erro ao enviar link de redefinição: ' + err.message)
                      } finally {
                        setSendingResetEmail(false)
                      }
                    }}
                    className="px-3 py-2.5 rounded-xl border border-dashed border-blue-400 dark:border-blue-600 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Mail size={14} className={sendingResetEmail ? 'animate-spin' : ''} />
                    {sendingResetEmail ? 'Enviando...' : 'Enviar Link por E-mail'}
                  </button>
                </div>

                <p className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  • <b>Senha Temp.:</b> Cria uma nova senha instantânea pronta para uso.<br />
                  • <b>Link por E-mail:</b> Envia link oficial do Supabase para o e-mail do usuário.
                </p>
              </div>
            </div>

            <div className={`px-6 py-4 border-t shrink-0 flex justify-end gap-3 ${isDark ? 'bg-black/20 border-white/10' : 'bg-gray-50 border-gray-100'}`}>
              <button 
                onClick={() => setEditingUser(null)}
                disabled={savingEdit}
                className="px-4 py-2 font-medium rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="px-6 py-2 font-bold text-black bg-[#D6A72B] hover:bg-[#E2BB57] rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {savingEdit ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modals de Confirmação */}
      {removeRoleModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-md rounded-2xl shadow-2xl overflow-hidden p-6 my-auto text-center animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            <AlertTriangle className="text-orange-500 mx-auto mb-4" size={40} />
            <h2 className="text-xl font-bold mb-2">Remover Cargo</h2>
            <p className={`mb-6 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
              Deseja realmente remover o cargo <strong>"{removeRoleModal}"</strong> das opções?
            </p>
            <div className="flex gap-3 justify-center">
              <button 
                onClick={() => setRemoveRoleModal(null)}
                className="px-4 py-2 font-medium rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={executeRemoveRole}
                disabled={savingRoles}
                className="px-6 py-2 font-bold text-white bg-red-500 hover:bg-red-600 rounded-lg transition-colors disabled:opacity-50"
              >
                Remover
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {blockUserModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-md rounded-2xl shadow-2xl overflow-hidden p-6 my-auto animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            {blockUserModal.banned_until ? (
              <>
                <CheckCircle2 className="text-green-500 mx-auto mb-4" size={40} />
                <h2 className="text-xl font-bold mb-2 text-center">Desbloquear Usuário</h2>
                <p className={`mb-6 text-sm text-center ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                  O usuário <strong>{blockUserModal.name}</strong> voltará a ter acesso ao sistema.
                </p>
                <div className="flex gap-3 justify-center">
                  <button
                    onClick={() => {
                      setBlockUserModal(null)
                      setBlockDays(30)
                      setBlockReason('')
                      setBlockPermanent(false)
                    }}
                    className="px-4 py-2 font-medium rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => executeToggleBlock()}
                    className="px-6 py-2 font-bold text-white bg-green-500 hover:bg-green-600 rounded-lg transition-colors"
                  >
                    Confirmar
                  </button>
                </div>
              </>
            ) : (
              <>
                <Ban className="text-orange-500 mx-auto mb-4" size={40} />
                <h2 className="text-xl font-bold mb-2 text-center">Bloquear Usuário</h2>
                <p className={`mb-4 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                  Bloquear o acesso de <strong>{blockUserModal.name}</strong> ao sistema.
                </p>

                {/* Tipo de Bloqueio */}
                <div className="mb-4">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Tipo de Bloqueio</label>
                  <div className="flex gap-3">
                    <label className={`flex-1 flex items-center justify-center gap-2 p-3 rounded-xl border cursor-pointer transition-all ${
                      !blockPermanent
                        ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/10'
                        : 'border-gray-200 dark:border-white/10 hover:border-orange-300'
                    }`}>
                      <input
                        type="radio"
                        name="blockType"
                        checked={!blockPermanent}
                        onChange={() => setBlockPermanent(false)}
                        className="sr-only"
                      />
                      <span className="text-sm font-medium">Temporário</span>
                    </label>
                    <label className={`flex-1 flex items-center justify-center gap-2 p-3 rounded-xl border cursor-pointer transition-all ${
                      blockPermanent
                        ? 'border-red-500 bg-red-50 dark:bg-red-500/10'
                        : 'border-gray-200 dark:border-white/10 hover:border-red-300'
                    }`}>
                      <input
                        type="radio"
                        name="blockType"
                        checked={blockPermanent}
                        onChange={() => setBlockPermanent(true)}
                        className="sr-only"
                      />
                      <span className="text-sm font-medium">Permanente</span>
                    </label>
                  </div>
                </div>

                {/* Dias (se não for permanente) */}
                {!blockPermanent && (
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Quantidade de Dias</label>
                    <div className="grid grid-cols-4 gap-2">
                      {[7, 15, 30, 60].map(d => (
                        <button
                          key={d}
                          onClick={() => setBlockDays(d)}
                          className={`py-2 px-3 rounded-lg text-sm font-medium border transition-all ${
                            blockDays === d
                              ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/10 text-orange-600'
                              : 'border-gray-200 dark:border-white/10 hover:border-orange-300'
                          }`}
                        >
                          {d} dias
                        </button>
                      ))}
                    </div>
                    <div className="mt-2">
                      <input
                        type="number"
                        min="1"
                        max="365"
                        value={blockDays}
                        onChange={e => setBlockDays(Math.max(1, Math.min(365, parseInt(e.target.value) || 1)))}
                        className={`w-full px-4 py-2 rounded-xl border outline-none text-center ${isDark ? 'bg-[#0a0a0c] border-white/10' : 'bg-gray-50 border-gray-200'}`}
                        placeholder="Ou digite outro valor..."
                      />
                    </div>
                  </div>
                )}

                {/* Motivo do Bloqueio */}
                <div className="mb-6">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Motivo do Bloqueio</label>
                  <select
                    value={blockReason}
                    onChange={e => setBlockReason(e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border outline-none ${isDark ? 'bg-[#0a0a0c] border-white/10' : 'bg-gray-50 border-gray-200'}`}
                  >
                    <option value="">Selecione um motivo...</option>
                    <option value="Solicitação do próprio usuário">Solicitação do próprio usuário</option>
                    <option value="Desligamento">Desligamento</option>
                    <option value="Férias/Ferias">Férias/Férias</option>
                    <option value="Afastamento médico">Afastamento médico</option>
                    <option value="Comportamento inadequado">Comportamento inadequado</option>
                    <option value="Compartilhamento de conta">Compartilhamento de conta</option>
                    <option value="Atividade suspeita">Atividade suspeita</option>
                    <option value="Outro">Outro</option>
                  </select>
                  {blockReason === 'Outro' && (
                    <input
                      type="text"
                      placeholder="Descreva o motivo..."
                      className={`mt-2 w-full px-4 py-2 rounded-xl border outline-none ${isDark ? 'bg-[#0a0a0c] border-white/10' : 'bg-gray-50 border-gray-200'}`}
                      onChange={e => setBlockReason(e.target.value)}
                    />
                  )}
                </div>

                <div className="flex gap-3 justify-center">
                  <button
                    onClick={() => {
                      setBlockUserModal(null)
                      setBlockDays(30)
                      setBlockReason('')
                      setBlockPermanent(false)
                    }}
                    className="px-4 py-2 font-medium rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => executeToggleBlock(blockDays, blockReason, blockPermanent)}
                    disabled={!blockReason}
                    className="px-6 py-2 font-bold text-white bg-orange-500 hover:bg-orange-600 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {blockPermanent ? 'Bloquear Permanentemente' : `Bloquear por ${blockDays} dia${blockDays > 1 ? 's' : ''}`}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {deleteUserModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-md rounded-2xl shadow-2xl overflow-hidden p-6 my-auto animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mb-4">
                <Trash2 className="text-red-500" size={32} />
              </div>
              <h2 className="text-xl font-bold mb-2 text-red-500">Atenção: Ação Irreversível</h2>
              <p className={`mb-4 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                Todas as referências a este usuário podem ser afetadas.<br/><br/>
                Para excluir permanentemente o usuário <strong>{deleteUserModal.name}</strong>, digite o email dele abaixo:
              </p>
              
              <div className="font-mono text-sm bg-black/5 dark:bg-white/5 px-3 py-1.5 rounded mb-4 select-all">
                {deleteUserModal.email}
              </div>

              <input
                type="text"
                placeholder="Digite o email exato..."
                value={deleteEmailInput}
                onChange={e => setDeleteEmailInput(e.target.value)}
                className={`w-full px-4 py-3 rounded-xl border outline-none text-center mb-6 transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-red-500' : 'bg-gray-50 border-gray-200 focus:border-red-500'}`}
              />

              <div className="flex gap-3 justify-center w-full">
                <button 
                  onClick={() => {
                    setDeleteUserModal(null)
                    setDeleteEmailInput('')
                  }}
                  className="px-4 py-2 font-medium rounded-lg flex-1 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={executeDelete}
                  disabled={deleteEmailInput !== deleteUserModal.email}
                  className="px-6 py-2 font-bold text-white bg-red-500 hover:bg-red-600 flex-1 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Excluir
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Test API Modal via Portal */}
      {testApiModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
          <div className={`w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden p-6 my-auto animate-in zoom-in-95 duration-200 ${isDark ? 'bg-[#15161A] border border-white/10' : 'bg-white'}`}>
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-[#25D366]/10 flex items-center justify-center mb-4">
                <MessageCircle className="text-[#25D366]" size={32} />
              </div>
              <h2 className="text-xl font-bold mb-2">Testar Conexão WhatsApp</h2>
              <p className={`mb-6 text-sm ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                Digite um número de WhatsApp (com DDI e DDD) para receber uma mensagem de teste.
              </p>
              
              <input
                type="text"
                placeholder="Ex: 5511999999999"
                value={testNumber}
                onChange={e => setTestNumber(e.target.value)}
                className={`w-full px-4 py-3 rounded-xl border outline-none text-center text-lg mb-6 transition-colors ${isDark ? 'bg-[#0a0a0c] border-white/10 focus:border-[#25D366]' : 'bg-gray-50 border-gray-200 focus:border-[#25D366]'}`}
                onKeyDown={e => e.key === 'Enter' && handleTestApi()}
              />

              <div className="flex gap-3 justify-center w-full">
                <button 
                  onClick={() => {
                    setTestApiModal(false)
                    setTestNumber('')
                  }}
                  className="px-4 py-2 font-medium rounded-lg flex-1 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleTestApi}
                  disabled={!testNumber.trim() || isTestingApi}
                  className="px-6 py-2 font-bold text-white bg-[#25D366] hover:bg-[#1DA851] flex-1 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isTestingApi ? 'Enviando...' : 'Enviar Teste'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
