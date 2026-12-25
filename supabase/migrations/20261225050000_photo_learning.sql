-- Private training signals, tied to a confirmed save. No image or transcript.
create table public.photo_feedback (
  user_id uuid not null references auth.users on delete cascade,
  meal_id uuid not null references public.meals on delete cascade,
  mutation_id text not null,
  position integer not null,
  detected text not null,
  chosen text not null,
  provider text,
  created_at timestamptz not null default now(),
  primary key(user_id,mutation_id,position)
);
create index photo_recent on public.photo_feedback(user_id,created_at desc);
create table public.food_candidates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  nutrition jsonb not null,
  status text not null default 'pending' check(status in ('pending','rejected','approved')),
  created_at timestamptz not null default now(),
  unique(user_id,name)
);
create unique index one_approved_food on public.food_candidates(lower(name)) where status='approved';
alter table public.photo_feedback enable row level security;
alter table public.food_candidates enable row level security;
revoke all on public.photo_feedback,public.food_candidates from anon,authenticated;
grant all on public.photo_feedback,public.food_candidates to service_role;

-- Run only after a successful receipt. Replay cannot duplicate a correction.
create function public.record_photo_choices(p_mutation_id text,p_items jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); mid uuid; x jsonb; pos int:=0; dish text;
begin
  select r.meal_id into mid from public.meal_log_receipts r
    join public.meals m on m.id=r.meal_id and m.user_id=uid
    where r.user_id=uid and r.mutation_id=p_mutation_id;
  if mid is null then return; end if;
  for x in select value from jsonb_array_elements(p_items) limit 30 loop
    pos:=pos+1;
    dish:=trim(x->>'food_name');
    if length(dish) between 1 and 100 and length(x->>'detected') between 1 and 100
       and exists(select from public.meal_items where meal_id=mid and food_name=dish) then
      insert into public.photo_feedback(user_id,meal_id,mutation_id,position,detected,chosen,provider)
      values(uid,mid,p_mutation_id,pos,x->>'detected',dish,left(x->>'provider',32))
      on conflict do nothing;
      if found and jsonb_typeof(x->'candidate')='object' and pg_column_size(x->'candidate')<1024 then
        insert into public.food_candidates(user_id,name,nutrition) values(uid,dish,x->'candidate')
          on conflict do nothing;
      end if;
    end if;
  end loop;
end $$;
revoke execute on function public.record_photo_choices(text,jsonb) from public,anon;
grant execute on function public.record_photo_choices(text,jsonb) to authenticated;

-- Preserve any measured serving already present.
update public.ifct_foods f set serving_weight_g=d.g,serving_unit=d.unit
from (values
 ('Vegetable Pulao',200,'serving'),('Pulao',200,'serving'),('Veg Biryani',250,'serving'),
 ('Sabzi (mixed vegetable)',150,'serving'),('Aloo Matar',150,'serving'),
 ('Matar Paneer',150,'serving'),('Paneer Butter Masala',150,'serving'),
 ('Dal tadka',150,'serving'),('Dal (yellow lentils)',150,'serving'),
 ('Rajma Masala',150,'serving'),('Curd (Dahi, Full Fat)',100,'serving'),
 ('Chapati/Roti',45,'piece'),('Tandoori roti',45,'piece'),('Paratha (Plain)',80,'piece'),
 ('Upma',150,'serving'),('Plain Dosa',100,'piece'),('Samosa',90,'piece')
) d(name,g,unit)
where f.name=d.name and coalesce(nullif(trim(f.serving_unit),''),'g')='g'
and coalesce(f.serving_weight_g,100)=100;
