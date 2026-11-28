begin;

create function public.pep_pdf_access(object_key text, operation text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  with account as (
    select
      auth.uid() as id,
      exists (
        select 1 from po_app.user_roles where user_id = auth.uid() and role = 'creator'
      ) as creator,
      exists (
        select 1 from po_app.user_roles where user_id = auth.uid() and role = 'approver'
      ) as approver
  )
  select coalesce(case operation
    when 'upload' then account.creator and split_part(object_key, '/', 1) = account.id::text
      and object_key ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$'
    when 'read' then (account.creator and split_part(object_key, '/', 1) = account.id::text)
      or (account.approver and exists (
        select 1 from po_app.purchase_orders
        where original_object_key = object_key and status = 'submitted'
      ))
    when 'cleanup' then account.creator and split_part(object_key, '/', 1) = account.id::text
      and not exists (
        select 1 from po_app.purchase_orders where original_object_key = object_key
      )
    else false
  end, false)
  from account;
$$;

revoke all on function public.pep_pdf_access(text, text) from public, anon;
grant execute on function public.pep_pdf_access(text, text) to authenticated;

create policy pep_upload_original on storage.objects for insert to authenticated
  with check (bucket_id = 'po-originals' and public.pep_pdf_access(name, 'upload'));
create policy pep_read_original on storage.objects for select to authenticated
  using (bucket_id = 'po-originals' and public.pep_pdf_access(name, 'read'));
create policy pep_cleanup_unlinked_original on storage.objects for delete to authenticated
  using (bucket_id = 'po-originals' and public.pep_pdf_access(name, 'cleanup'));

commit;
