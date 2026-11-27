-- Change these addresses to match the users you created in Supabase Auth.
do $$
declare
  account record;
  account_id uuid;
begin
  for account in
    select * from (values
      ('creator1@example.com', 'creator'),
      ('creator2@example.com', 'creator'),
      ('approver1@example.com', 'approver'),
      ('lead1@example.com', 'creator'),
      ('lead1@example.com', 'approver')
    ) as assignments(email, role)
  loop
    select id into strict account_id from auth.users where email = account.email;
    insert into po_app.user_roles (user_id, role)
    values (account_id, account.role::po_app.user_role)
    on conflict do nothing;
  end loop;
end $$;
