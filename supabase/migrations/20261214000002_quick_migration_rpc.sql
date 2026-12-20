-- GymApra Quick Migration / stage 02. Requires stage 01.
-- Candidate: review against latest authorization branch, then test in isolation.
-- Does not change existing RLS, auth functions, payments or existing data.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.quick_import_members_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_rows jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_row jsonb;
  v_index bigint;
  v_key uuid;
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_join date;
  v_plan uuid;
  v_start date;
  v_end date;
  v_fee numeric;
  v_paid numeric;
  v_due numeric;
  v_field text;
  v_value text;
  v_member uuid;
  v_existing_branch uuid;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and destination required' USING ERRCODE = '42501';
  END IF;

  -- No client-supplied actor/role. Require active owner/manager membership.
  -- Owner can use active branches in own gym; manager must have explicit mapping.
  -- Legacy partner and users with missing gym_users rows are denied by design.
  SELECT gu.role INTO v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
    AND gu.status = 'active' AND gu.role IN ('owner', 'manager')
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import not permitted' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.branches b
  WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
  END IF;
  IF v_role = 'manager' THEN
    PERFORM 1 FROM public.user_branch_access uba
    JOIN public.gym_users gu ON gu.id = uba.gym_user_id
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
      AND uba.branch_id = p_branch_id
    FOR SHARE OF uba;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Expected an array of import rows' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
     OR octet_length(p_rows::text) > 1000000 THEN
    RAISE EXCEPTION 'Import exceeds row or payload limit' USING ERRCODE = '22023';
  END IF;

  -- Serialize imports across branches of the same gym. This lock is NOT shared
  -- with existing manual registration until that path is updated separately.
  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  PERFORM 1 FROM public.membership_plans mp
  WHERE mp.branch_id = p_branch_id AND mp.is_active
  LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Create an active membership plan for this branch first' USING ERRCODE = '22023';
  END IF;

  FOR v_row, v_index IN
    SELECT x.value, x.ordinality FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(value, ordinality)
  LOOP
    -- Each nested block is a subtransaction: member + membership both succeed or both fail.
    BEGIN
      IF jsonb_typeof(v_row) <> 'object' THEN
        RAISE EXCEPTION 'Invalid row' USING ERRCODE = 'GM001';
      END IF;
      v_key := nullif(btrim(v_row->>'row_id'), '')::uuid;
      IF v_key IS NULL THEN
        RAISE EXCEPTION 'Missing stable row ID' USING ERRCODE = 'GM001';
      END IF;
      SELECT m.id, m.branch_id INTO v_member, v_existing_branch
      FROM public.members m WHERE m.gym_id = p_gym_id AND m.migration_row_id = v_key;
      IF FOUND THEN
        -- No overwrite. Do not disclose other branch IDs/member IDs.
        IF v_existing_branch = p_branch_id THEN
          v_results := v_results || jsonb_build_array(jsonb_build_object(
            'row_index',v_index,'row_id',v_key,'status','already_imported','member_id',v_member));
        ELSE
          v_results := v_results || jsonb_build_array(jsonb_build_object(
            'row_index',v_index,'row_id',v_key,'status','skipped','reason','Import row already used'));
        END IF;
        CONTINUE;
      END IF;

      v_name := btrim(coalesce(v_row->>'full_name', ''));
      v_phone := regexp_replace(coalesce(v_row->>'phone',''), '[^0-9]', '', 'g');
      IF length(v_phone)=12 AND left(v_phone,2)='91' THEN v_phone := right(v_phone,10);
      ELSIF length(v_phone)=11 AND left(v_phone,1)='0' THEN v_phone := right(v_phone,10);
      END IF;
      v_email := nullif(lower(btrim(v_row->>'email')), '');
      v_notes := nullif(btrim(v_row->>'notes'), '');
      IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$'
         OR length(v_notes) > 500 OR length(v_email) > 254
         OR (v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
        RAISE EXCEPTION 'Invalid member information' USING ERRCODE = 'GM001';
      END IF;

      -- All financial inputs must be canonical non-negative amounts, never NaN or rounded silently.
      FOREACH v_field IN ARRAY ARRAY['agreed_fee','opening_paid_amount','opening_due_amount'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' THEN
          RAISE EXCEPTION 'Invalid financial amount' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_fee := nullif(btrim(v_row->>'agreed_fee'), '')::numeric;
      v_paid := nullif(btrim(v_row->>'opening_paid_amount'), '')::numeric;
      v_due := nullif(btrim(v_row->>'opening_due_amount'), '')::numeric;
      IF (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_paid > v_fee)
        OR (v_fee IS NOT NULL AND v_due IS NOT NULL AND v_due > v_fee)
        OR (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_due IS NOT NULL AND v_fee <> v_paid + v_due) THEN
        RAISE EXCEPTION 'Opening amounts do not reconcile' USING ERRCODE = 'GM001';
      END IF;
      -- Preserve missing values; do not infer a previously paid amount from a current plan price.
      FOREACH v_field IN ARRAY ARRAY['joining_date','start_date','end_date'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Dates must be YYYY-MM-DD' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_join := nullif(btrim(v_row->>'joining_date'), '')::date;
      v_start := nullif(btrim(v_row->>'start_date'), '')::date;
      v_end := nullif(btrim(v_row->>'end_date'), '')::date;
      v_plan := nullif(btrim(v_row->>'plan_id'), '')::uuid;
      IF v_join > v_today THEN
        RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = 'GM001';
      END IF;
      IF v_plan IS NULL THEN
        IF v_start IS NOT NULL OR v_end IS NOT NULL OR v_fee IS NOT NULL OR v_paid IS NOT NULL OR v_due IS NOT NULL THEN
          RAISE EXCEPTION 'Membership information requires a plan' USING ERRCODE = 'GM001';
        END IF;
      ELSE
        IF v_start IS NULL OR v_end IS NULL OR v_end < v_start THEN
          RAISE EXCEPTION 'Valid membership start and expiry dates required' USING ERRCODE = 'GM001';
        END IF;
        PERFORM 1 FROM public.membership_plans mp
        WHERE mp.id = v_plan AND mp.branch_id = p_branch_id AND mp.is_active
        FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Plan not available in destination branch' USING ERRCODE = 'GM001';
        END IF;
      END IF;

      -- Cross-branch duplicate detection without revealing the matching record.
      -- Compare normalized phones even if the existing record is formatted differently.
      IF EXISTS (
        SELECT 1 FROM public.members m
        JOIN public.branches b ON b.id = m.branch_id
        CROSS JOIN LATERAL (SELECT regexp_replace(m.phone,'[^0-9]','','g') AS digits) d
        WHERE b.gym_id = p_gym_id AND
          CASE WHEN length(d.digits)=12 AND left(d.digits,2)='91' THEN right(d.digits,10)
               WHEN length(d.digits)=11 AND left(d.digits,1)='0' THEN right(d.digits,10)
               ELSE d.digits END = v_phone
      ) THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'row_index',v_index,'row_id',v_key,'status','skipped','reason','Possible duplicate in gym; review manually'));
        CONTINUE;
      END IF;

      INSERT INTO public.members (gym_id,branch_id,full_name,phone,email,notes,status,joining_date,imported_at,migration_row_id)
      VALUES (p_gym_id,p_branch_id,v_name,v_phone,v_email,v_notes,'active',v_join,now(),v_key)
      RETURNING id INTO v_member;
      IF v_plan IS NOT NULL THEN
        INSERT INTO public.memberships (gym_id,branch_id,member_id,plan_id,start_date,end_date,status,agreed_fee,opening_paid_amount,opening_due_amount)
        VALUES (p_gym_id,p_branch_id,v_member,v_plan,v_start,v_end,
          CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END,
          v_fee,v_paid,v_due);
      END IF;
      -- No payments, receipts, attendance or invitation records are created.
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'row_index',v_index,'row_id',v_key,'status','imported','member_id',v_member));
    EXCEPTION
      WHEN SQLSTATE 'GM001' THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'row_index',v_index,'status','failed','reason',SQLERRM));
      WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'row_index',v_index,'status','failed','reason','Invalid date, identifier or amount'));
      WHEN unique_violation OR foreign_key_violation OR check_violation OR not_null_violation THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'row_index',v_index,'status','failed','reason','Database rejected row; review and retry','code',SQLSTATE));
      -- Unexpected errors propagate and roll back the whole RPC, rather than hide systemic failure.
    END;
  END LOOP;
  RETURN v_results;
END;
$function$;

REVOKE ALL ON FUNCTION public.quick_import_members_v1(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quick_import_members_v1(uuid,uuid,jsonb) TO authenticated;
COMMIT;
