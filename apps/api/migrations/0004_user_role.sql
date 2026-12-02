-- Rôle du compte : 'mappeur' (défaut) ou 'superadmin' (créé au démarrage depuis SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD).
alter table "user" add column "role" text not null default 'mappeur';
