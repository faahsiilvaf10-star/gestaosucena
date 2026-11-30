-- =============================================================================
-- FIX: Lembrete WhatsApp - Envio obrigatório para o grupo + horário exato e responsáveis
-- =============================================================================
-- 1. Resiliência de configurações: desembrulha v_settings e v_civil_groups se armazenados
--    como strings JSON ou JSONB duplamente codificados.
-- 2. Horário Exato: formata r.due_time com HH24:MI e substitui {hora}, {horario} e {hora_exata}.
--    Se o template não contiver a variável, anexa explicitamente '⏰ Horário: HH:MM'.
-- 3. Responsáveis no Grupo: resolve os nomes de todos os responsáveis (atribuído + mencionados)
--    e substitui {responsaveis} ou anexa '👥 Responsáveis: Nome 1, Nome 2...'.
-- 4. Envio Garantido ao Grupo: se o grupo estiver configurado (v_group_id), o lembrete
--    é SEMPRE enviado ao grupo, mesmo quando usuários específicos são selecionados.
--    Adicionalmente, se for direcionado a usuários específicos, envia também aos telefones
--    individuais configurados.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pg_net";
CREATE EXTENSION IF NOT EXISTS "pg_cron";

ALTER TABLE public.reminders ADD COLUMN IF NOT EXISTS last_notified_at timestamptz;

DROP POLICY IF EXISTS "Sistema pode inserir notificacoes" ON public.reminder_notifications;
CREATE POLICY "Sistema pode inserir notificacoes"
  ON public.reminder_notifications
  FOR INSERT
  WITH CHECK (true);

GRANT INSERT ON public.reminder_notifications TO service_role;
GRANT INSERT ON public.reminder_notifications TO postgres;
GRANT SELECT ON public.reminder_notifications TO postgres;
GRANT UPDATE ON public.reminders TO postgres;
GRANT SELECT ON public.reminders TO postgres;
GRANT SELECT ON public.reminder_mentions TO postgres;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.reminder_notifications;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

CREATE OR REPLACE FUNCTION public.cron_send_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings jsonb;
  v_civil_groups jsonb;
  v_reminders_enabled boolean;
  v_base_url text;
  v_endpoint text;
  v_endpoint_fallback text;

  v_current_ts timestamp;
  v_current_date date;
  v_current_time text;
  v_current_dow integer;

  r record;
  m record;
  v_payload jsonb;
  v_message text;
  v_data_str text;
  v_time_str text;
  v_responsaveis_str text;
  v_creator_name text;
  v_creator_phone text;
  v_assigned_phone text;
  v_is_advance boolean;
  v_advance_days integer;
BEGIN
  -- 1. Carregar configurações globais do WhatsApp
  SELECT value INTO v_settings FROM global_settings WHERE key = 'whatsapp_settings';

  -- Desembrulhar string JSONB se necessário
  WHILE jsonb_typeof(v_settings) = 'string' LOOP
    BEGIN
      v_settings := (v_settings#>>'{}')::jsonb;
    EXCEPTION WHEN OTHERS THEN
      EXIT;
    END;
  END LOOP;

  IF v_settings IS NULL
     OR NULLIF(trim(v_settings->>'url'), '') IS NULL
     OR NULLIF(trim(v_settings->>'token'), '') IS NULL
     OR NULLIF(trim(v_settings->>'instanceId'), '') IS NULL THEN
    RETURN;
  END IF;

  v_reminders_enabled := COALESCE((v_settings->'reminders'->>'enabled')::boolean, false);
  IF NOT v_reminders_enabled THEN
    RETURN;
  END IF;

  SELECT value INTO v_civil_groups FROM global_settings WHERE key = 'whatsapp_groups_hydro-civil';
  WHILE jsonb_typeof(v_civil_groups) = 'string' LOOP
    BEGIN
      v_civil_groups := (v_civil_groups#>>'{}')::jsonb;
    EXCEPTION WHEN OTHERS THEN
      EXIT;
    END;
  END LOOP;

  -- 2. Horário atual (Fuso Pará/Brasília UTC-3)
  v_current_ts := now() AT TIME ZONE 'America/Belem';
  v_current_date := v_current_ts::date;
  v_current_time := to_char(v_current_ts, 'HH24:MI');
  v_current_dow := EXTRACT(DOW FROM v_current_ts)::integer;

  -- 3. Preparar endpoint W-API (/message/send-text singular) ou Evolution
  v_base_url := trim(trailing '/' from (v_settings->>'url'));

  IF v_base_url LIKE '%painel.w-api.app%' THEN
    v_base_url := 'https://api.w-api.app/v1';
  ELSIF v_base_url LIKE '%api.w-api.app%' AND v_base_url NOT LIKE '%/v1%' THEN
    v_base_url := v_base_url || '/v1';
  END IF;

  IF v_base_url LIKE '%api.w-api.app%' THEN
    v_endpoint := v_base_url || '/message/send-text?instanceId=' || (v_settings->>'instanceId');
    v_endpoint_fallback := NULL;
  ELSE
    v_endpoint := v_base_url || '/message/sendText/' || (v_settings->>'instanceId');
    v_endpoint_fallback := v_base_url || '/messages/sendText/' || (v_settings->>'instanceId');
  END IF;

  -- 4. Percorrer todos os lembretes pendentes ou em andamento
  FOR r IN
    SELECT * FROM reminders
    WHERE status IN ('Pendente', 'Em andamento')
  LOOP
    v_is_advance := false;
    v_advance_days := COALESCE((r.recurrence_config->>'advanceNotice')::integer, 0);

    DECLARE
      v_trigger_now boolean := false;
      v_is_target_day boolean := false;
      v_is_advance_day boolean := false;
      v_is_all_flag boolean := false;
      v_group_id text;
      v_phones text[] := '{}';
      v_raw_phone text;
      v_norm_phone text;
    BEGIN
      -- Verificar se hoje é o dia exato do lembrete
      IF r.is_recurring THEN
        IF r.recurrence_config->'days' @> to_jsonb(v_current_dow) THEN
          v_is_target_day := true;
        END IF;
      ELSE
        -- Lembrete de data específica dispara APENAS naquela data (evita repetir todo dia)
        IF r.due_date IS NOT NULL AND r.due_date::date = v_current_date THEN
          v_is_target_day := true;
        END IF;
      END IF;

      -- Verificar se hoje é o dia de aviso antecipado
      IF v_advance_days > 0 THEN
        IF r.is_recurring THEN
          IF r.recurrence_config->'days' @> to_jsonb((v_current_dow + v_advance_days) % 7) THEN
            v_is_advance_day := true;
          END IF;
        ELSE
          IF r.due_date IS NOT NULL AND (r.due_date::date - v_advance_days) = v_current_date THEN
            v_is_advance_day := true;
          END IF;
        END IF;
      END IF;

      -- Verificar horário
      IF v_is_target_day THEN
        IF r.due_time IS NOT NULL THEN
          IF to_char(r.due_time, 'HH24:MI') <= v_current_time THEN
            v_trigger_now := true;
            v_is_advance := false;
          END IF;
        ELSE
          IF v_current_time >= '06:00' THEN
            v_trigger_now := true;
            v_is_advance := false;
          END IF;
        END IF;
      END IF;

      IF v_is_advance_day AND NOT v_trigger_now THEN
        IF v_current_time >= '16:00' THEN
          v_trigger_now := true;
          v_is_advance := true;
        END IF;
      END IF;

      IF NOT v_trigger_now THEN
        CONTINUE;
      END IF;

      -- Evitar reenvio no mesmo dia
      IF r.last_notified_at IS NOT NULL
         AND (r.last_notified_at AT TIME ZONE 'America/Belem')::date = v_current_date THEN
        CONTINUE;
      END IF;

      -- Montar mensagem a partir dos templates configurados no Admin
      IF v_is_advance THEN
        v_message := COALESCE(
          NULLIF(v_settings->'messageTemplates'->>'lembreteAmanha', ''),
          '⏳ *Aviso Antecipado de Lembrete*' || chr(10) || chr(10) || '📌 *{titulo}*' || chr(10) || '_{descricao}_' || chr(10) || chr(10) || '📅 Data: {data}' || chr(10) || '⏰ Horário: {hora}'
        );
      ELSE
        v_message := COALESCE(
          NULLIF(v_settings->'messageTemplates'->>'lembreteHoje', ''),
          '🔔 *Lembrete Automático*' || chr(10) || chr(10) || '📌 *{titulo}*' || chr(10) || '_{descricao}_' || chr(10) || chr(10) || '📅 Data: {data}' || chr(10) || '⏰ Horário: {hora}'
        );
      END IF;

      SELECT
        COALESCE(
          NULLIF(trim(raw_user_meta_data->>'name'), ''),
          NULLIF(trim(raw_user_meta_data->>'nome'), ''),
          NULLIF(trim(raw_user_meta_data->>'full_name'), ''),
          'Usuário'
        ),
        COALESCE(
          raw_user_meta_data->>'whatsapp',
          raw_user_meta_data->>'phone',
          raw_user_meta_data->>'telefone'
        )
      INTO v_creator_name, v_creator_phone
      FROM auth.users
      WHERE id = r.creator_id;

      v_creator_name := COALESCE(v_creator_name, 'Usuário');

      IF r.is_recurring THEN
        v_data_str := to_char(
          v_current_date + (CASE WHEN v_is_advance THEN v_advance_days ELSE 0 END),
          'DD/MM/YYYY'
        );
      ELSE
        v_data_str := COALESCE(
          to_char(r.due_date::date, 'DD/MM/YYYY'),
          to_char(v_current_date + (CASE WHEN v_is_advance THEN v_advance_days ELSE 0 END), 'DD/MM/YYYY')
        );
      END IF;

      v_time_str := COALESCE(to_char(r.due_time, 'HH24:MI'), '06:00');

      v_message := replace(v_message, '{titulo}', COALESCE(r.title, ''));
      v_message := replace(v_message, '{descricao}', COALESCE(r.description, ''));
      v_message := replace(v_message, '{data}', v_data_str);
      v_message := replace(v_message, '{hora}', v_time_str);
      v_message := replace(v_message, '{horario}', v_time_str);
      v_message := replace(v_message, '{hora_exata}', v_time_str);

      -- Se o template não tem placeholder de horário, garantir que o horário do lembrete apareça
      IF r.due_time IS NOT NULL AND position(v_time_str in v_message) = 0 THEN
        v_message := v_message || chr(10) || '⏰ Horário: ' || v_time_str;
      END IF;

      v_is_all_flag := COALESCE((r.recurrence_config->>'isAll')::boolean, false)
        OR EXISTS (
          SELECT 1 FROM reminder_mentions
          WHERE reminder_id = r.id AND user_id::text = 'ALL'
        );

      -- Resolver nomes dos responsáveis
      IF v_is_all_flag THEN
        v_responsaveis_str := 'Todos';
      ELSE
        SELECT string_agg(DISTINCT nome, ', ')
        INTO v_responsaveis_str
        FROM (
          SELECT COALESCE(
            NULLIF(trim(u.raw_user_meta_data->>'name'), ''),
            NULLIF(trim(u.raw_user_meta_data->>'nome'), ''),
            NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
            'Usuário'
          ) AS nome
          FROM (
            SELECT r.assigned_user_id AS uid WHERE r.assigned_user_id IS NOT NULL AND r.assigned_user_id != 'ALL'
            UNION
            SELECT rm.user_id::text AS uid FROM reminder_mentions rm WHERE rm.reminder_id = r.id AND rm.user_id::text != 'ALL'
          ) target_users
          JOIN auth.users u ON u.id::text = target_users.uid
        ) sub;

        IF v_responsaveis_str IS NULL OR trim(v_responsaveis_str) = '' THEN
          v_responsaveis_str := v_creator_name;
        END IF;
      END IF;

      IF position('{responsaveis}' in v_message) > 0 THEN
        v_message := replace(v_message, '{responsaveis}', v_responsaveis_str);
      ELSE
        v_message := v_message || chr(10) || '👥 Responsáveis: ' || v_responsaveis_str;
      END IF;

      IF position('{criador}' in v_message) > 0 THEN
        v_message := replace(v_message, '{criador}', v_creator_name);
      ELSE
        v_message := v_message || chr(10) || '👤 Criado por: ' || v_creator_name;
      END IF;

      -- Resolver grupo do ambiente do lembrete
      IF r.environment = 'hydro-civil' THEN
        v_group_id := COALESCE(
          NULLIF(trim(v_civil_groups->>'reminders'), ''),
          NULLIF(trim(v_civil_groups->>'groupId'), '')
        );
      ELSE
        v_group_id := COALESCE(
          NULLIF(trim(v_settings->'reminders'->>'specificGroupId'), ''),
          NULLIF(trim(v_settings->>'groupId'), '')
        );
      END IF;

      -- 1. ENVIO PARA O GRUPO CONFIGURADO (SE EXISTIR)
      IF v_group_id IS NOT NULL THEN
        v_payload := jsonb_build_object(
          'number', v_group_id,
          'phone', v_group_id,
          'groupId', v_group_id,
          'text', v_message,
          'message', v_message
        );

        PERFORM net.http_post(
          url := v_endpoint,
          body := v_payload,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (v_settings->>'token'),
            'apikey', (v_settings->>'token')
          ),
          timeout_milliseconds := 10000
        );

        IF v_endpoint_fallback IS NOT NULL THEN
          PERFORM net.http_post(
            url := v_endpoint_fallback,
            body := v_payload,
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || (v_settings->>'token'),
              'apikey', (v_settings->>'token')
            ),
            timeout_milliseconds := 10000
          );
        END IF;
      END IF;

      -- 2. ENVIO INDIVIDUAL (CRIADOR + ATRIBUÍDO + MENCIONADOS)
      -- Envia individualmente caso seja direcionado a pessoas específicas OU caso não haja grupo configurado
      IF NOT v_is_all_flag OR v_group_id IS NULL THEN
        SELECT COALESCE(
          raw_user_meta_data->>'whatsapp',
          raw_user_meta_data->>'phone',
          raw_user_meta_data->>'telefone'
        )
        INTO v_assigned_phone
        FROM auth.users
        WHERE id = r.assigned_user_id;

        FOR v_raw_phone IN
          SELECT phone FROM (
            SELECT v_creator_phone AS phone
            UNION ALL
            SELECT v_assigned_phone AS phone
            UNION ALL
            SELECT COALESCE(
              u.raw_user_meta_data->>'whatsapp',
              u.raw_user_meta_data->>'phone',
              u.raw_user_meta_data->>'telefone'
            ) AS phone
            FROM reminder_mentions rm
            JOIN auth.users u ON u.id::text = rm.user_id::text
            WHERE rm.reminder_id = r.id AND rm.user_id::text != 'ALL'
          ) t
          WHERE phone IS NOT NULL AND trim(phone) != ''
        LOOP
          v_norm_phone := regexp_replace(v_raw_phone, '\D', '', 'g');
          IF length(v_norm_phone) >= 10 THEN
            IF v_norm_phone NOT LIKE '55%' THEN
              v_norm_phone := '55' || v_norm_phone;
            END IF;
            IF NOT (v_phones @> ARRAY[v_norm_phone]) THEN
              v_phones := array_append(v_phones, v_norm_phone);
            END IF;
          END IF;
        END LOOP;

        FOREACH v_norm_phone IN ARRAY v_phones
        LOOP
          v_payload := jsonb_build_object(
            'number', v_norm_phone,
            'phone', v_norm_phone,
            'text', v_message,
            'message', v_message
          );

          PERFORM net.http_post(
            url := v_endpoint,
            body := v_payload,
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || (v_settings->>'token'),
              'apikey', (v_settings->>'token')
            ),
            timeout_milliseconds := 10000
          );

          IF v_endpoint_fallback IS NOT NULL THEN
            PERFORM net.http_post(
              url := v_endpoint_fallback,
              body := v_payload,
              headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || (v_settings->>'token'),
                'apikey', (v_settings->>'token')
              ),
              timeout_milliseconds := 10000
            );
          END IF;
        END LOOP;
      END IF;

      -- Inserir notificação in-app para os envolvidos (todos se isAll, ou mencionados + atribuído + criador)
      IF v_is_all_flag THEN
        INSERT INTO reminder_notifications (user_id, reminder_id, type, title, message)
        SELECT u, r.id, 'lembrete',
               '🔔 Lembrete: ' || r.title,
               COALESCE(r.description, 'Você tem um lembrete pendente.')
        FROM unnest(ARRAY(
          SELECT id FROM auth.users
          UNION
          SELECT user_id FROM reminder_mentions WHERE reminder_id = r.id AND user_id::text != 'ALL'
          UNION
          SELECT r.assigned_user_id WHERE r.assigned_user_id IS NOT NULL
          UNION
          SELECT r.creator_id
        )) AS u
        WHERE u IS NOT NULL;
      ELSE
        INSERT INTO reminder_notifications (user_id, reminder_id, type, title, message)
        SELECT u, r.id, 'lembrete',
               '🔔 Lembrete: ' || r.title,
               COALESCE(r.description, 'Você tem um lembrete pendente.')
        FROM unnest(ARRAY(
          SELECT user_id FROM reminder_mentions WHERE reminder_id = r.id AND user_id::text != 'ALL'
          UNION
          SELECT r.assigned_user_id WHERE r.assigned_user_id IS NOT NULL
          UNION
          SELECT r.creator_id
        )) AS u
        WHERE u IS NOT NULL;
      END IF;

      -- Marcar como notificado hoje
      UPDATE reminders SET last_notified_at = now() WHERE id = r.id;
    END;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cron_send_reminders() TO postgres;
GRANT EXECUTE ON FUNCTION public.cron_send_reminders() TO anon;
GRANT EXECUTE ON FUNCTION public.cron_send_reminders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cron_send_reminders() TO service_role;

DO $$
BEGIN
  PERFORM cron.unschedule('reminders_minutely');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'reminders_minutely',
  '* * * * *',
  $$ SELECT public.cron_send_reminders(); $$
);
