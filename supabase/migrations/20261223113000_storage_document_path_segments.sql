-- Dots inside filenames are valid. Reject directory traversal by path segment.
alter table public.kyc_documents drop constraint if exists kyc_authority_owner_path;
alter table public.kyc_documents add constraint kyc_authority_owner_path
  check (kind <> 'authority' or (
    split_part(path,'/',1) = owner_id::text
    and path like owner_id::text || '/%'
    and path !~ '(^|/)[.]{1,2}(/|$)'
    and path !~ '[[:cntrl:]]'
    and strpos(path,'//') = 0
    and right(path,1) <> '/'
    and strpos(path,chr(92)) = 0
    and strpos(path,'%') = 0
    and strpos(path,'?') = 0
    and strpos(path,'#') = 0
    and length(path) <= 1024
  ));
notify pgrst, 'reload schema';
