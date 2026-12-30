-- The owner-docs bucket already allows 5 MB. Match that limit in the
-- registration decision and staff review routines behind the identity checks.
do $$
declare
  review_function regprocedure;
  definition text;
  old_limit constant text := 'not between 1 and 1048576';
  new_limit constant text := 'not between 1 and 5242880';
begin
  foreach review_function in array array[
    'public.decide_vendor_registration_before_identity(uuid,jsonb,text,jsonb,text[],text)'::regprocedure,
    'public.finish_vendor_review_before_identity(uuid,uuid,boolean,text)'::regprocedure
  ]
  loop
    definition := pg_get_functiondef(review_function);
    if position(old_limit in definition) = 0 then
      raise exception 'Expected registration document size check in %', review_function;
    end if;
    execute replace(definition, old_limit, new_limit);
  end loop;
end
$$;
