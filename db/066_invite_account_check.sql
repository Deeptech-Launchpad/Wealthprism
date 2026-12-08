-- Accepting an invitation may set a password only for an account nobody has used yet. "In use" means someone has signed in to it,
-- or it has accepted (or created) a membership in any family. security definer: family_members is row-level-secured by family.
create or replace function account_in_use(p_user_id uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from users u where u.id = p_user_id and u.last_login_at is not null)
      or exists (select 1 from family_members m where m.user_id = p_user_id and m.accepted_at is not null)
$$;
revoke all on function account_in_use(uuid) from public;
grant execute on function account_in_use(uuid) to app_user;
