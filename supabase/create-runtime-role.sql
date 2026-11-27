-- Run a private copy in the SQL editor. Replace this placeholder there only.
create role pep_api login password 'REPLACE_WITH_A_GENERATED_PASSWORD';
grant usage on schema po_app to pep_api;
grant select on po_app.user_roles to pep_api;
create policy api_read_user_roles on po_app.user_roles
  for select to pep_api using (true);
