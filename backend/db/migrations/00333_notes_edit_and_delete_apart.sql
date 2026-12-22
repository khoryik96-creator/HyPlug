-- notes: "Edit or delete anyone's notes" (notes:manage) is two permissions
-- now, so an owner can let a role edit anyone's notes without letting it
-- delete them: notes.any:update ("Edit notes") and notes.any:delete
-- ("Delete notes"). Your own notes stay with notes:create, as before.
-- Nobody loses access: every role a company saved, and every named role,
-- that had notes:manage gets both. Every one also knows both, so one saved
-- without notes:manage is not given them as a newly added default (what
-- the owner took away stays away). notes:manage, which no longer exists,
-- goes.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
UPDATE role_setting
SET permissions = array_remove(permissions, 'notes:manage') || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (permissions);
UPDATE role_setting
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update'];

UPDATE named_role
SET permissions = array_remove(permissions, 'notes:manage') || ARRAY['notes.any:delete', 'notes.any:update']
WHERE 'notes:manage' = ANY (permissions);
UPDATE named_role
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes:manage'), 'notes.any:delete'), 'notes.any:update')
  || ARRAY['notes.any:delete', 'notes.any:update'];

-- +goose Down
-- Either one gives back the permission they were split from.
UPDATE role_setting
SET permissions = array_remove(array_remove(permissions, 'notes.any:delete'), 'notes.any:update') || ARRAY['notes:manage']
WHERE permissions && ARRAY['notes.any:delete', 'notes.any:update'];
UPDATE role_setting
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || ARRAY['notes:manage'];

UPDATE named_role
SET permissions = array_remove(array_remove(permissions, 'notes.any:delete'), 'notes.any:update') || ARRAY['notes:manage']
WHERE permissions && ARRAY['notes.any:delete', 'notes.any:update'];
UPDATE named_role
SET known_permissions = array_remove(array_remove(array_remove(known_permissions, 'notes.any:delete'), 'notes.any:update'), 'notes:manage')
  || ARRAY['notes:manage'];
