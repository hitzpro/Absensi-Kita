-- ============================================================================
-- Open Attendance — Setup 1x untuk Supabase (Project URL + Service Role Key)
-- ============================================================================
-- Cara pakai:
-- 1. Buka Dashboard Supabase -> menu "SQL Editor" -> klik "New query".
-- 2. Tempel seluruh isi file ini lalu klik "Run".
-- 3. Di Vercel / .env, cukup isi:
--      SUPABASE_URL=https://<project-ref>.supabase.co
--      SUPABASE_SERVICE_ROLE_KEY=<service_role_secret_key>
-- 4. Seluruh tabel aplikasi akan dibuat otomatis saat server dijalankan.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.oa_db_query(
  p_sql text,
  p_params jsonb DEFAULT '[]'::jsonb,
  p_mode text DEFAULT 'query'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_sql text;
  v_resolved text := '';
  v_len integer;
  v_pos integer := 1;
  v_ch text;
  v_in_quote boolean := false;
  v_num_str text;
  v_idx integer;
  v_elem jsonb;
  v_elem_type text;
  v_num_val text;
  v_rows jsonb := '[]'::jsonb;
  v_row_count integer := 0;
BEGIN
  IF p_mode = 'exec' THEN
    EXECUTE p_sql;
    RETURN jsonb_build_object('rows', '[]'::jsonb, 'rowCount', 0);
  END IF;

  -- Strip trailing semicolon so query can be wrapped safely
  v_clean_sql := regexp_replace(trim(p_sql), ';\s*$', '');
  v_len := length(v_clean_sql);

  -- Single-pass non-recursive placeholder binder ($1, $2, ...)
  -- Uses native PostgreSQL quote_literal() for strings and strict numeric validation
  WHILE v_pos <= v_len LOOP
    v_ch := substr(v_clean_sql, v_pos, 1);

    IF v_ch = '''' THEN
      v_resolved := v_resolved || v_ch;
      IF v_in_quote AND v_pos < v_len AND substr(v_clean_sql, v_pos + 1, 1) = '''' THEN
        v_resolved := v_resolved || '''';
        v_pos := v_pos + 2;
        CONTINUE;
      END IF;
      v_in_quote := NOT v_in_quote;
      v_pos := v_pos + 1;
      CONTINUE;
    END IF;

    IF NOT v_in_quote AND v_ch = '$' AND v_pos < v_len AND substr(v_clean_sql, v_pos + 1, 1) ~ '[0-9]' THEN
      v_num_str := '';
      v_pos := v_pos + 1;
      WHILE v_pos <= v_len AND substr(v_clean_sql, v_pos, 1) ~ '[0-9]' LOOP
        v_num_str := v_num_str || substr(v_clean_sql, v_pos, 1);
        v_pos := v_pos + 1;
      END LOOP;

      v_idx := v_num_str::integer;
      v_elem := p_params -> (v_idx - 1);
      v_elem_type := jsonb_typeof(v_elem);

      IF v_elem IS NULL OR v_elem_type = 'null' THEN
        v_resolved := v_resolved || 'NULL';
      ELSIF v_elem_type = 'boolean' THEN
        v_resolved := v_resolved || CASE WHEN (v_elem::boolean) THEN 'TRUE' ELSE 'FALSE' END;
      ELSIF v_elem_type = 'number' THEN
        v_num_val := v_elem #>> '{}';
        IF v_num_val !~ '^-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$' THEN
          RAISE EXCEPTION 'Invalid numeric parameter';
        END IF;
        v_resolved := v_resolved || v_num_val;
      ELSIF v_elem_type = 'string' THEN
        v_resolved := v_resolved || quote_literal(v_elem #>> '{}');
      ELSE
        v_resolved := v_resolved || quote_literal(v_elem::text);
      END IF;
      CONTINUE;
    END IF;

    v_resolved := v_resolved || v_ch;
    v_pos := v_pos + 1;
  END LOOP;

  IF p_mode = 'query' THEN
    EXECUTE format(
      'SELECT COALESCE(jsonb_agg(to_jsonb(_oa_t)), ''[]''::jsonb) FROM (%s) AS _oa_t',
      v_resolved
    ) INTO v_rows;
    RETURN jsonb_build_object(
      'rows', COALESCE(v_rows, '[]'::jsonb),
      'rowCount', COALESCE(jsonb_array_length(v_rows), 0)
    );
  ELSIF p_mode = 'returning' THEN
    EXECUTE format(
      'WITH _oa_r AS (%s) SELECT COALESCE(jsonb_agg(to_jsonb(_oa_r)), ''[]''::jsonb) FROM _oa_r',
      v_resolved
    ) INTO v_rows;
    RETURN jsonb_build_object(
      'rows', COALESCE(v_rows, '[]'::jsonb),
      'rowCount', COALESCE(jsonb_array_length(v_rows), 0)
    );
  ELSE
    EXECUTE v_resolved;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    RETURN jsonb_build_object('rows', '[]'::jsonb, 'rowCount', v_row_count);
  END IF;
END;
$$;

-- Keamanan ketat: HANYA service_role (backend server) yang boleh memanggil fungsi ini!
REVOKE ALL ON FUNCTION public.oa_db_query(text, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oa_db_query(text, jsonb, text) FROM anon;
REVOKE ALL ON FUNCTION public.oa_db_query(text, jsonb, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.oa_db_query(text, jsonb, text) TO service_role;
