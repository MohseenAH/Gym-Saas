-- SELECT only. Expect two rows, both true. Normalized hashes exclude CR.
SELECT p.oid::regprocedure AS signature,
       (prosecdef AND proconfig @> ARRAY['search_path=""']
        AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
        AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
        AND CASE WHEN pronargs = 5 THEN
          NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
          AND encode(sha256(convert_to(replace(prosrc, chr(13), ''), 'UTF8')), 'hex') = 'ddefb07ec7e6767286d219111a0f98b6226dfaa667ffba9ac734b9218a29d762'
        ELSE encode(sha256(convert_to(replace(prosrc, chr(13), ''), 'UTF8')), 'hex') = 'efcbc03b0cc06a88ef8b6845101b275ca04b407d9882093abf8fb458457765bc' END
       ) IS TRUE AS ok
FROM pg_proc p WHERE p.oid IN (
  'public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean,text)'::regprocedure,
  'public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean)'::regprocedure
) ORDER BY pronargs;
