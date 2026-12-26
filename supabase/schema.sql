create table if not exists public.board_game_shelf_collections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  games jsonb not null check (jsonb_typeof(games) = 'array'),
  updated_at timestamptz not null default now()
);

alter table public.board_game_shelf_collections enable row level security;

revoke all on public.board_game_shelf_collections from anon, authenticated;
grant select, insert, update on public.board_game_shelf_collections to authenticated;

drop policy if exists "Users can read their own game shelf" on public.board_game_shelf_collections;
create policy "Users can read their own game shelf"
  on public.board_game_shelf_collections for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own game shelf" on public.board_game_shelf_collections;
create policy "Users can create their own game shelf"
  on public.board_game_shelf_collections for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own game shelf" on public.board_game_shelf_collections;
create policy "Users can update their own game shelf"
  on public.board_game_shelf_collections for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
