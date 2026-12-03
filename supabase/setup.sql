-- Ink & Voice: Supabase 설정 (SQL Editor에 통째로 붙여 넣고 Run)
-- 여러 번 실행해도 괜찮아요.

-- ===== 1. 회원 정보 =====
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  login_id text unique not null,
  role text not null default 'student' check (role in ('student', 'teacher')),
  name text not null default '',
  name_ko text default '',
  school text default '',
  grade int,
  email text default '',
  phone text default '',
  advisor text default 'Teacher',
  level text default '',
  avatar text,                       -- 캐릭터 사진 (작게 줄인 jpeg)
  marketing boolean default false,
  marketing_at timestamptz,
  privacy_agreed_at timestamptz,
  joined_at timestamptz default now()
);

-- ===== 2. 녹음 =====
create table if not exists public.records (
  id text primary key,
  student uuid not null references public.profiles(id) on delete cascade,
  date text not null default '',
  title text not null default 'Untitled',
  script text default '',
  done boolean default true,
  feedback text default '',
  feedback_by text default '',
  feedback_at text default '',
  feedback_seen_at text default '',
  video_path text,                   -- 영상 저장소 안의 파일 위치
  created_at timestamptz default now()
);
create index if not exists records_student_idx on public.records(student, created_at desc);

-- ===== 3. 선생님인지 확인 =====
create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher');
$$;

-- 가입하면 회원 정보를 자동으로 만들어요. 역할은 'student'로 시작해요.
-- 단, 아이디가 'teacher'이고 아직 선생님이 한 명도 없을 때만 그 계정을 선생님으로 만들어요 (첫 선생님 계정)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
        r text := case when lower(m->>'login_id') = 'teacher'
                        and not exists (select 1 from public.profiles where role = 'teacher') then 'teacher' else 'student' end;
begin
  insert into public.profiles (id, login_id, role, name, name_ko, school, grade, email, phone, marketing, marketing_at, privacy_agreed_at)
  values (new.id, lower(m->>'login_id'), r, coalesce(m->>'name', ''), coalesce(m->>'name_ko', ''), coalesce(m->>'school', ''),
          nullif(m->>'grade', '')::int, coalesce(m->>'email', ''), coalesce(m->>'phone', ''),
          coalesce((m->>'marketing')::boolean, false),
          case when coalesce((m->>'marketing')::boolean, false) then now() end, now())
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- 학생이 스스로 역할(선생님)이나 아이디를 바꾸지 못하게
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid()가 비어 있으면 Supabase 관리 화면(SQL Editor)에서 직접 바꾸는 경우라 허용해요
  if (new.role is distinct from old.role or new.login_id is distinct from old.login_id)
     and auth.uid() is not null and not public.is_teacher() then
    raise exception 'not allowed';
  end if;
  return new;
end $$;
drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles for each row execute function public.protect_profile();

-- 회원가입 화면에서 아이디 중복 확인 (아이디만 확인하고 다른 정보는 안 보여줘요)
create or replace function public.login_id_taken(lid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where login_id = lower(lid));
$$;
grant execute on function public.login_id_taken(text) to anon, authenticated;

-- 회원 완전 삭제 (선생님만). 영상 파일은 화면에서 먼저 지워요.
create or replace function public.delete_member(target uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_teacher() then raise exception 'teacher only'; end if;
  if (select role from public.profiles where id = target) <> 'student' then raise exception 'students only'; end if;
  delete from auth.users where id = target;   -- 회원 정보·녹음 기록도 함께 지워져요
  return true;
end $$;
grant execute on function public.delete_member(uuid) to authenticated;

-- ===== 4. 권한 규칙 (RLS): 학생은 자기 것만, 선생님은 전부 =====
-- 로그인한 사람만 표를 쓸 수 있게 열어 줘요 (어떤 줄을 볼 수 있는지는 아래 규칙이 정해요)
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.records to authenticated;
revoke all on public.profiles, public.records from anon;
alter table public.profiles enable row level security;
alter table public.records enable row level security;

drop policy if exists "profiles read" on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (id = auth.uid() or public.is_teacher());
create policy "profiles update" on public.profiles for update to authenticated using (id = auth.uid() or public.is_teacher());

drop policy if exists "records read" on public.records;
drop policy if exists "records insert" on public.records;
drop policy if exists "records update" on public.records;
drop policy if exists "records delete" on public.records;
create policy "records read" on public.records for select to authenticated using (student = auth.uid() or public.is_teacher());
create policy "records insert" on public.records for insert to authenticated with check (student = auth.uid());
create policy "records update" on public.records for update to authenticated using (student = auth.uid() or public.is_teacher());
create policy "records delete" on public.records for delete to authenticated using (student = auth.uid() or public.is_teacher());

-- ===== 5. 영상 저장소 (비공개). 파일 위치: <학생 uuid>/<녹음 id>.mp4 =====
insert into storage.buckets (id, name, public, file_size_limit)
values ('videos', 'videos', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "videos read" on storage.objects;
drop policy if exists "videos insert" on storage.objects;
drop policy if exists "videos delete" on storage.objects;
create policy "videos read" on storage.objects for select to authenticated
  using (bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_teacher()));
create policy "videos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "videos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_teacher()));

-- ===== 6. 이미 만들어 둔 계정이 있으면 회원 정보 채우기 =====
insert into public.profiles (id, login_id, name, name_ko, school, grade)
select u.id, lower(u.raw_user_meta_data->>'login_id'), coalesce(u.raw_user_meta_data->>'name', ''),
       coalesce(u.raw_user_meta_data->>'name_ko', ''), coalesce(u.raw_user_meta_data->>'school', ''),
       nullif(u.raw_user_meta_data->>'grade', '')::int
from auth.users u
where u.raw_user_meta_data->>'login_id' is not null
on conflict (id) do nothing;

-- ===== 7. 선생님 계정 지정 =====
update public.profiles set role = 'teacher', name = 'Teacher' where login_id = 'teacher';
