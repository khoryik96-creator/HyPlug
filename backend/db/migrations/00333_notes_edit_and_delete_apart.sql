-- notes: editing and deleting are apart, so an owner can let a role edit
-- notes without deleting them.
--   Write notes (notes:create) held "and edit or delete your own": now
--   Edit notes (notes:update) and Delete notes (notes:delete).
--   "Edit or delete anyone's notes" (notes:manage) is now Edit anyone's
--   notes (notes.any:update) and Delete anyone's notes (notes.any:delete).
-- Nobody gains or loses access: every role a company saved, and every named
-- role, that had notes:create gets the two for its own notes, and one that
-- had notes:manage gets the two for anyone's. A role that knew the old one
-- knows the new ones, so a role saved without it is not given them as a
-- newly added default (what the owner took away stays away); one that never
-- knew it keeps getting them from its defaults, as it got the old one.
-- notes:manage, which no longer exists, goes.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
UPDATE role_setting
SET permissions = array_remove(array_remove(permissions, 'notes:delete'), 'notes:update') || ARRAY['notes:delete', 'notes:update']
WHERE 'notes:create' = ANY (permissions);
UPDATE role_setting
SET known_permissions = array_remove(array_remove(known_permissions, 'notes:delete'), 'notes:update') || ARRAY['notes:delete', 'notes:update']
WHERE 'notes:create' = ANY (known_permissions);
UPDATE role_setting
SET permissions = array_remove(array_remove(array_remove(permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (permissions);
UPDATE role_setting
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (known_permissions);

UPDATE named_role
SET permissions = array_remove(array_remove(permissions, 'notes:delete'), 'notes:update') || ARRAY['notes:delete', 'notes:update']
WHERE 'notes:create' = ANY (permissions);
UPDATE named_role
SET known_permissions = array_remove(array_remove(known_permissions, 'notes:delete'), 'notes:update') || ARRAY['notes:delete', 'notes:update']
WHERE 'notes:create' = ANY (known_permissions);
UPDATE named_role
SET permissions = array_remove(array_remove(array_remove(permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (permissions);
UPDATE named_role
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (known_permissions);

-- +goose Down
-- Write notes takes back your own notes' editing and deleting, and either
-- of anyone's gives back the permission they were split from.
UPDATE role_setting
SET permissions = array_remove(array_remove(array_remove(array_remove(array_remove(permissions,
    'notes:delete'), 'notes:update'), 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || CASE WHEN permissions && ARRAY['notes.any:delete', 'notes.any:update'] THEN ARRAY['notes:manage'] ELSE ARRAY[]::text[] END;
UPDATE role_setting
SET known_permissions = array_remove(array_remove(array_remove(array_remove(array_remove(known_permissions,
    'notes:delete'), 'notes:update'), 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || CASE WHEN known_permissions && ARRAY['notes.any:delete', 'notes.any:update'] THEN ARRAY['notes:manage'] ELSE ARRAY[]::text[] END;

UPDATE named_role
SET permissions = array_remove(array_remove(array_remove(array_remove(array_remove(permissions,
    'notes:delete'), 'notes:update'), 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || CASE WHEN permissions && ARRAY['notes.any:delete', 'notes.any:update'] THEN ARRAY['notes:manage'] ELSE ARRAY[]::text[] END;
UPDATE named_role
SET known_permissions = array_remove(array_remove(array_remove(array_remove(array_remove(known_permissions,
    'notes:delete'), 'notes:update'), 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || CASE WHEN known_permissions && ARRAY['notes.any:delete', 'notes.any:update'] THEN ARRAY['notes:manage'] ELSE ARRAY[]::text[] END;
