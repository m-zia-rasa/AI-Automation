-- Stage 2 seed: two sample tenants. No secrets and no personal data here.
-- Webhook secrets are generated and stored encrypted in stage 3; recipients (Telegram chat, email, WhatsApp number)
-- are entered later from the admin panel. All channels start disabled.
insert into public.tenants (slug, name, is_demo, settings) values
  (
    'zeb-hazaragi',
    'Zeb Hazaragi (demo shop)',
    true,
    '{"language":"fa","channels":{"telegram":{"enabled":false},"email":{"enabled":false},"whatsapp":{"enabled":false}}}'::jsonb
  ),
  (
    'sample-cafe',
    'Sample Cafe (second demo tenant)',
    true,
    '{"language":"en","channels":{"telegram":{"enabled":false},"email":{"enabled":false},"whatsapp":{"enabled":false}}}'::jsonb
  )
on conflict (slug) do nothing;
