alter table public.prediction_records
  add column if not exists body text,
  add column if not exists credibility_reason text,
  add column if not exists sources jsonb,
  add column if not exists data_as_of text;
