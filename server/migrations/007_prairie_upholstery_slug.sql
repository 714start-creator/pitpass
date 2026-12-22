-- The renamed shop's page address follows its new name: /partners/upholstery-easy-edmonton -> /partners/prairie-upholstery-edmonton.
-- To undo: UPDATE partners SET slug = 'upholstery-easy-edmonton' WHERE id = '5bc173fa-f0fd-4413-81f4-182dff54ed2d';
INSERT INTO partner_changes(partner_id, user_id, by_admin, field, old_value, new_value, status)
SELECT p.id, (SELECT id FROM users WHERE is_admin ORDER BY created_at LIMIT 1), true, 'slug', p.slug, 'prairie-upholstery-edmonton', 'applied'
FROM partners p WHERE p.id = '5bc173fa-f0fd-4413-81f4-182dff54ed2d' AND p.slug <> 'prairie-upholstery-edmonton'
  AND NOT EXISTS (SELECT 1 FROM partners WHERE slug = 'prairie-upholstery-edmonton');

UPDATE partners SET slug = 'prairie-upholstery-edmonton'
WHERE id = '5bc173fa-f0fd-4413-81f4-182dff54ed2d'
  AND NOT EXISTS (SELECT 1 FROM partners WHERE slug = 'prairie-upholstery-edmonton');
