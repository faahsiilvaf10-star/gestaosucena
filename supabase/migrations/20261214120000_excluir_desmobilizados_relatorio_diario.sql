-- ====================================================================================
-- MIGRATION: Equipamento desmobilizado fora do relatório diário do grupo
-- Execute este script no SQL Editor do painel do Supabase.
--
-- Regra: desmobilizado (status = 'Desmobilizado' ou last_exit_reason =
-- 'demobilized') não conta como "em operação", não entra na lista de
-- manutenção e não gera nenhuma informação no grupo — em nenhuma data
-- posterior à desmobilização. A desmobilização em si continua sendo
-- avisada uma única vez pelo fluxo de Equipamentos (todos.tsx), que não
-- passa por esta função.
--
-- Base: definição de cron_send_daily_equipment_report() em
-- 20261020120000_create_aso_equipamentos_whatsapp_cron.sql, com os dois
-- filtros de desmobilizado acrescentados explicitamente.
-- ====================================================================================

CREATE OR REPLACE FUNCTION public.cron_send_daily_equipment_report()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  settings_json JSONB;
  enabled BOOLEAN;
  group_id TEXT;
  hora_envio TEXT;
  api_url TEXT;
  api_token TEXT;
  instance_id TEXT;
  template_text TEXT;
  hora_atual TIME;
  data_atual DATE;
  horario_envio TIME;
  qtd_operando INTEGER := 0;
  qtd_manutencao INTEGER := 0;
  lista_manut TEXT := '';
  message_text TEXT;
  equipment RECORD;
BEGIN
  SELECT value INTO settings_json
  FROM global_settings
  WHERE key = 'whatsapp_settings';

  IF settings_json IS NULL THEN
    RAISE NOTICE 'Configurações do WhatsApp não encontradas';
    RETURN;
  END IF;

  enabled := COALESCE((settings_json->'relatorioDiarioEquipamentos'->>'enabled')::BOOLEAN, false);
  IF NOT enabled THEN
    RETURN;
  END IF;

  hora_envio := COALESCE(settings_json->'relatorioDiarioEquipamentos'->>'horaEnvio', '08:00');
  group_id := COALESCE(settings_json->'relatorioDiarioEquipamentos'->>'specificGroupId', settings_json->>'groupId', '');

  IF group_id = '' THEN
    RAISE NOTICE 'Grupo WhatsApp não configurado para relatório de equipamentos';
    RETURN;
  END IF;

  api_url := settings_json->>'url';
  api_token := settings_json->>'token';
  instance_id := settings_json->>'instanceId';
  template_text := COALESCE(
    settings_json->'messageTemplates'->>'relatorioDiarioEquipamentos',
    '📊 *RELATÓRIO DIÁRIO DE EQUIPAMENTOS*\n\n📅 *Data:* {data}\n🕐 *Hora:* {hora}\n\n✅ *Em operação:* {quantidade_operando}\n🔧 *Em manutenção:* {quantidade_manutencao}\n\n{lista_manutencao}\n\n_Mensagem automática - Sucena_'
  );

  IF api_url = '' OR api_token = '' OR instance_id = '' THEN
    RAISE NOTICE 'Credenciais da API WhatsApp não configuradas';
    RETURN;
  END IF;

  horario_envio := hora_envio::TIME;
  hora_atual := CURRENT_TIME AT TIME ZONE 'America/Belem';
  data_atual := CURRENT_DATE;

  IF ABS(EXTRACT(MINUTE FROM hora_atual) - EXTRACT(MINUTE FROM horario_envio)) > 1 THEN
    RETURN;
  END IF;

  -- Desmobilizados fora da contagem de operando.
  SELECT COUNT(*) INTO qtd_operando
  FROM eq_equipments
  WHERE location_status = 'inside'
    AND COALESCE(status, '') <> 'Desmobilizado'
    AND COALESCE(last_exit_reason, '') <> 'demobilized';

  FOR equipment IN
    SELECT
      name,
      tag,
      last_exit_reason,
      updated_at
    FROM eq_equipments
    WHERE location_status = 'outside'
      AND last_exit_reason IN ('manutencao', 'manutenção', 'preventiva', 'corretiva', 'emergencial')
      -- Desmobilizado fora da lista de manutenção (nunca aparece no grupo).
      AND COALESCE(status, '') <> 'Desmobilizado'
      AND COALESCE(last_exit_reason, '') <> 'demobilized'
    ORDER BY name ASC
  LOOP
    qtd_manutencao := qtd_manutencao + 1;

    DECLARE
      tempo_manut TEXT;
      minutos_diff BIGINT;
      horas_diff BIGINT;
      dias_diff BIGINT;
    BEGIN
      minutos_diff := EXTRACT(EPOCH FROM (NOW() - equipment.updated_at)) / 60;

      IF minutos_diff < 60 THEN
        tempo_manut := CAST(FLOOR(minutos_diff) AS TEXT) || 'min';
      ELSIF minutos_diff < 1440 THEN
        horas_diff := minutos_diff / 60;
        tempo_manut := CAST(FLOOR(horas_diff) AS TEXT) || 'h';
      ELSE
        dias_diff := minutos_diff / 1440;
        tempo_manut := CAST(FLOOR(dias_diff) AS TEXT) || 'd';
      END IF;
    END;

    lista_manut := lista_manut || '🔧 ' || COALESCE(equipment.name, 'N/A') ||
                    ' (' || COALESCE(equipment.tag, 'N/A') || ') - ' ||
                    COALESCE(tempo_manut, '?') || '\n';
  END LOOP;

  message_text := template_text;
  message_text := REPLACE(message_text, '{data}', TO_CHAR(data_atual, 'DD/MM/YYYY'));
  message_text := REPLACE(message_text, '{hora}', TO_CHAR(hora_atual, 'HH24:MI'));
  message_text := REPLACE(message_text, '{quantidade_operando}', CAST(qtd_operando AS TEXT));
  message_text := REPLACE(message_text, '{quantidade_manutencao}', CAST(qtd_manutencao AS TEXT));

  IF lista_manut = '' THEN
    message_text := REPLACE(message_text, '{lista_manutencao}', '_(Nenhum equipamento em manutenção)_');
  ELSE
    message_text := REPLACE(message_text, '{lista_manutencao}', '🔧 *Em manutenção:*\n' || lista_manut);
  END IF;

  PERFORM net.http_post(
    url := api_url || '/message/sendText/' || instance_id,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || api_token
    ),
    body := jsonb_build_object(
      'number', group_id,
      'phone', group_id,
      'text', message_text,
      'message', message_text
    )
  );

  RAISE NOTICE 'Relatório diário de equipamentos enviado: % em operação, % em manutenção',
    qtd_operando, qtd_manutencao;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cron_send_daily_equipment_report() TO postgres;
GRANT EXECUTE ON FUNCTION public.cron_send_daily_equipment_report() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cron_send_daily_equipment_report() TO service_role;
