import { queryWithTenant, getClientWithTenant, pool } from '../db/pool.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DisciplineCategory {
  id: number;
  name: string;
  general_description: string | null;
  characteristics: string | null;
  impact_victim: string | null;
  impact_perpetrator: string | null;
  impact_school: string | null;
}

export interface DisciplineEducationLevel {
  id: number;
  code: string;
  name: string;
  sort_order: number;
}

export interface DisciplineBehaviorGroup {
  id: number;
  category_id: number;
  group_name: string;
  description: string | null;
  /** Jenjang handbook dari perilaku-perilaku dalam group ini (KB-TK/SD/SMP-SMA). */
  education_level_code?: string | null;
}

export interface DisciplineBehaviorDetail {
  id: number;
  group_id: number;
  behavior_text: string;
}

export interface DisciplineHandlingGuideline {
  id: number;
  category_id: number;
  level_id: number;
  target_type: string;
  step_number: number;
  guideline_text: string;
}

export interface DisciplineConsequenceGuideline {
  id: number;
  category_id: number;
  level_id: number;
  consequence_type: string;
  consequence_text: string;
}

export interface DisciplineRequiredDocument {
  id: number;
  category_id: number;
  level_id: number;
  document_name: string;
  template_url: string | null;
  description: string | null;
}

export interface SearchParams {
  q?: string;
  category_id?: number;
  level_id?: number;
  group_id?: number;
}

// ─── Categories ───────────────────────────────────────────────────────────────

export async function listCategories(tenantId: string): Promise<DisciplineCategory[]> {
  const { rows } = await queryWithTenant<DisciplineCategory>(
    tenantId,
    `SELECT * FROM discipline_categories ORDER BY id`,
  );
  return rows;
}

export async function getCategoryById(tenantId: string, id: number): Promise<DisciplineCategory> {
  const { rows } = await queryWithTenant<DisciplineCategory>(
    tenantId,
    `SELECT * FROM discipline_categories WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new NotFoundError('DisciplineCategory', String(id));
  return rows[0];
}

export async function createCategory(
  tenantId: string,
  input: Omit<DisciplineCategory, 'id'>
): Promise<DisciplineCategory> {
  const { rows } = await queryWithTenant<DisciplineCategory>(
    tenantId,
    `INSERT INTO discipline_categories (name, general_description, characteristics, impact_victim, impact_perpetrator, impact_school)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [input.name, input.general_description, input.characteristics, input.impact_victim, input.impact_perpetrator, input.impact_school],
  );
  return rows[0]!;
}

export async function updateCategory(
  tenantId: string,
  id: number,
  input: Partial<Omit<DisciplineCategory, 'id'>>
): Promise<DisciplineCategory> {
  const client = await getClientWithTenant(tenantId);
  try {
    const sets: string[] = ['updated_at = now()'];
    const values: unknown[] = [];
    let i = 1;
    if (input.name !== undefined)          { sets.push(`name = $${i++}`);          values.push(input.name); }
    if (input.general_description !== undefined) { sets.push(`general_description = $${i++}`); values.push(input.general_description); }
    if (input.characteristics !== undefined) { sets.push(`characteristics = $${i++}`); values.push(input.characteristics); }
    if (input.impact_victim !== undefined) { sets.push(`impact_victim = $${i++}`);   values.push(input.impact_victim); }
    if (input.impact_perpetrator !== undefined) { sets.push(`impact_perpetrator = $${i++}`); values.push(input.impact_perpetrator); }
    if (input.impact_school !== undefined) { sets.push(`impact_school = $${i++}`);  values.push(input.impact_school); }
    values.push(id);
    const { rows } = await client.query<DisciplineCategory>(
      `UPDATE discipline_categories SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
      values,
    );
    if (!rows[0]) throw new NotFoundError('DisciplineCategory', String(id));
    return rows[0]!;
  } finally {
    client.release();
  }
}

export async function deleteCategory(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_categories WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineCategory', String(id));
}

// ─── Education Levels ─────────────────────────────────────────────────────────

export async function listEducationLevels(tenantId: string): Promise<DisciplineEducationLevel[]> {
  const { rows } = await queryWithTenant<DisciplineEducationLevel>(
    tenantId,
    `SELECT * FROM discipline_education_levels ORDER BY sort_order, id`,
  );
  return rows;
}

export async function createEducationLevel(
  tenantId: string,
  input: Omit<DisciplineEducationLevel, 'id'>
): Promise<DisciplineEducationLevel> {
  const { rows } = await queryWithTenant<DisciplineEducationLevel>(
    tenantId,
    `INSERT INTO discipline_education_levels (code, name, sort_order)
     VALUES ($1, $2, $3) RETURNING *`,
    [input.code, input.name, input.sort_order ?? 0],
  );
  return rows[0]!;
}

export async function updateEducationLevel(
  tenantId: string,
  id: number,
  input: Partial<Omit<DisciplineEducationLevel, 'id'>>
): Promise<DisciplineEducationLevel> {
  const { rows } = await queryWithTenant<DisciplineEducationLevel>(
    tenantId,
    `UPDATE discipline_education_levels
     SET code = COALESCE($1, code),
         name = COALESCE($2, name),
         sort_order = COALESCE($3, sort_order)
     WHERE id = $4 RETURNING *`,
    [input.code, input.name, input.sort_order, id],
  );
  if (!rows[0]) throw new NotFoundError('DisciplineEducationLevel', String(id));
  return rows[0]!;
}

export async function deleteEducationLevel(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_education_levels WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineEducationLevel', String(id));
}

// ─── Behavior Groups ──────────────────────────────────────────────────────────

export async function listBehaviorGroups(tenantId: string, categoryId?: number): Promise<DisciplineBehaviorGroup[]> {
  const { rows } = await queryWithTenant<DisciplineBehaviorGroup>(
    tenantId,
    categoryId
      ? `SELECT bg.*,
             (SELECT el.code FROM discipline_behavior_details bd
              JOIN discipline_behavior_levels bl ON bl.behavior_id = bd.id
              JOIN discipline_education_levels el ON el.id = bl.level_id
              WHERE bd.group_id = bg.id
              GROUP BY el.code LIMIT 1) AS education_level_code
         FROM discipline_behavior_groups bg WHERE bg.category_id = $1 ORDER BY bg.id`
      : `SELECT bg.*,
             (SELECT el.code FROM discipline_behavior_details bd
              JOIN discipline_behavior_levels bl ON bl.behavior_id = bd.id
              JOIN discipline_education_levels el ON el.id = bl.level_id
              WHERE bd.group_id = bg.id
              GROUP BY el.code LIMIT 1) AS education_level_code
         FROM discipline_behavior_groups bg ORDER BY bg.id`,
    categoryId ? [categoryId] : [],
  );
  return rows;
}

export async function createBehaviorGroup(
  tenantId: string,
  input: Omit<DisciplineBehaviorGroup, 'id'>
): Promise<DisciplineBehaviorGroup> {
  const { rows } = await queryWithTenant<DisciplineBehaviorGroup>(
    tenantId,
    `INSERT INTO discipline_behavior_groups (category_id, group_name, description)
     VALUES ($1, $2, $3) RETURNING *`,
    [input.category_id, input.group_name, input.description],
  );
  return rows[0]!;
}

export async function deleteBehaviorGroup(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_behavior_groups WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineBehaviorGroup', String(id));
}

// ─── Behavior Details ─────────────────────────────────────────────────────────

export async function listBehaviorDetails(
  tenantId: string,
  groupId?: number
): Promise<DisciplineBehaviorDetail[]> {
  const { rows } = await queryWithTenant<DisciplineBehaviorDetail>(
    tenantId,
    groupId
      ? `SELECT * FROM discipline_behavior_details WHERE group_id = $1 ORDER BY id`
      : `SELECT * FROM discipline_behavior_details ORDER BY id`,
    groupId ? [groupId] : [],
  );
  return rows;
}

export async function createBehaviorDetail(
  tenantId: string,
  input: Omit<DisciplineBehaviorDetail, 'id'>
): Promise<DisciplineBehaviorDetail> {
  console.log('[DEBUG] createBehaviorDetail called:', { tenantId, input });
  const { rows } = await queryWithTenant<DisciplineBehaviorDetail>(
    tenantId,
    `INSERT INTO discipline_behavior_details (group_id, behavior_text)
     VALUES ($1, $2) RETURNING *`,
    [input.group_id, input.behavior_text],
  );
  console.log('[DEBUG] createBehaviorDetail result:', rows[0]);
  return rows[0]!;
}

export async function deleteBehaviorDetail(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_behavior_details WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineBehaviorDetail', String(id));
}

// ─── Behavior Levels (Pivot) ──────────────────────────────────────────────────

export async function setBehaviorLevels(
  tenantId: string,
  behaviorId: number,
  levelIds: number[]
): Promise<void> {
  const client = await getClientWithTenant(tenantId);
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM discipline_behavior_levels WHERE behavior_id = $1`,
      [behaviorId],
    );
    for (const levelId of levelIds) {
      await client.query(
        `INSERT INTO discipline_behavior_levels (behavior_id, level_id) VALUES ($1, $2)`,
        [behaviorId, levelId],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getBehaviorLevels(tenantId: string, behaviorId: number): Promise<number[]> {
  const { rows } = await queryWithTenant<{ level_id: number }>(
    tenantId,
    `SELECT level_id FROM discipline_behavior_levels WHERE behavior_id = $1`,
    [behaviorId],
  );
  return rows.map(r => r.level_id);
}

// ─── Handling Guidelines ────────────────────────────────────────────────────

export async function listHandlingGuidelines(
  tenantId: string,
  categoryId?: number,
  levelId?: number
): Promise<DisciplineHandlingGuideline[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (categoryId) {
    conditions.push(`category_id = $${idx++}`);
    values.push(categoryId);
  }
  if (levelId) {
    conditions.push(`level_id = $${idx++}`);
    values.push(levelId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await queryWithTenant<DisciplineHandlingGuideline>(
    tenantId,
    `SELECT * FROM discipline_handling_guidelines ${where} ORDER BY category_id, level_id, target_type, step_number`,
    values,
  );
  return rows;
}

export async function createHandlingGuideline(
  tenantId: string,
  input: Omit<DisciplineHandlingGuideline, 'id'>
): Promise<DisciplineHandlingGuideline> {
  const { rows } = await queryWithTenant<DisciplineHandlingGuideline>(
    tenantId,
    `INSERT INTO discipline_handling_guidelines (category_id, level_id, target_type, step_number, guideline_text)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [input.category_id, input.level_id, input.target_type, input.step_number, input.guideline_text],
  );
  return rows[0]!;
}

export async function updateHandlingGuideline(
  tenantId: string,
  id: number,
  input: Partial<Omit<DisciplineHandlingGuideline, 'id'>>
): Promise<DisciplineHandlingGuideline> {
  const { rows } = await queryWithTenant<DisciplineHandlingGuideline>(
    tenantId,
    `UPDATE discipline_handling_guidelines
     SET category_id = COALESCE($1, category_id),
         level_id = COALESCE($2, level_id),
         target_type = COALESCE($3, target_type),
         step_number = COALESCE($4, step_number),
         guideline_text = COALESCE($5, guideline_text)
     WHERE id = $6 RETURNING *`,
    [input.category_id, input.level_id, input.target_type, input.step_number, input.guideline_text, id],
  );
  if (!rows[0]) throw new NotFoundError('DisciplineHandlingGuideline', String(id));
  return rows[0]!;
}

export async function deleteHandlingGuideline(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_handling_guidelines WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineHandlingGuideline', String(id));
}

// ─── Consequence Guidelines ──────────────────────────────────────────────────

export async function listConsequenceGuidelines(
  tenantId: string,
  categoryId?: number,
  levelId?: number
): Promise<DisciplineConsequenceGuideline[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (categoryId) {
    conditions.push(`category_id = $${idx++}`);
    values.push(categoryId);
  }
  if (levelId) {
    conditions.push(`level_id = $${idx++}`);
    values.push(levelId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await queryWithTenant<DisciplineConsequenceGuideline>(
    tenantId,
    `SELECT * FROM discipline_consequence_guidelines ${where} ORDER BY category_id, level_id, consequence_type`,
    values,
  );
  return rows;
}

export async function createConsequenceGuideline(
  tenantId: string,
  input: Omit<DisciplineConsequenceGuideline, 'id'>
): Promise<DisciplineConsequenceGuideline> {
  const { rows } = await queryWithTenant<DisciplineConsequenceGuideline>(
    tenantId,
    `INSERT INTO discipline_consequence_guidelines (category_id, level_id, consequence_type, consequence_text)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [input.category_id, input.level_id, input.consequence_type, input.consequence_text],
  );
  return rows[0]!;
}

export async function updateConsequenceGuideline(
  tenantId: string,
  id: number,
  input: Partial<Omit<DisciplineConsequenceGuideline, 'id'>>
): Promise<DisciplineConsequenceGuideline> {
  const { rows } = await queryWithTenant<DisciplineConsequenceGuideline>(
    tenantId,
    `UPDATE discipline_consequence_guidelines
     SET category_id = COALESCE($1, category_id),
         level_id = COALESCE($2, level_id),
         consequence_type = COALESCE($3, consequence_type),
         consequence_text = COALESCE($4, consequence_text)
     WHERE id = $5 RETURNING *`,
    [input.category_id, input.level_id, input.consequence_type, input.consequence_text, id],
  );
  if (!rows[0]) throw new NotFoundError('DisciplineConsequenceGuideline', String(id));
  return rows[0]!;
}

export async function deleteConsequenceGuideline(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_consequence_guidelines WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineConsequenceGuideline', String(id));
}

// ─── Required Documents ───────────────────────────────────────────────────────

export async function listRequiredDocuments(
  tenantId: string,
  categoryId?: number,
  levelId?: number
): Promise<DisciplineRequiredDocument[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (categoryId) {
    conditions.push(`category_id = $${idx++}`);
    values.push(categoryId);
  }
  if (levelId) {
    conditions.push(`level_id = $${idx++}`);
    values.push(levelId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await queryWithTenant<DisciplineRequiredDocument>(
    tenantId,
    `SELECT * FROM discipline_required_documents ${where} ORDER BY category_id, level_id`,
    values,
  );
  return rows;
}

export async function createRequiredDocument(
  tenantId: string,
  input: Omit<DisciplineRequiredDocument, 'id'>
): Promise<DisciplineRequiredDocument> {
  const { rows } = await queryWithTenant<DisciplineRequiredDocument>(
    tenantId,
    `INSERT INTO discipline_required_documents (category_id, level_id, document_name, template_url, description)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [input.category_id, input.level_id, input.document_name, input.template_url, input.description],
  );
  return rows[0]!;
}

export async function updateRequiredDocument(
  tenantId: string,
  id: number,
  input: Partial<Omit<DisciplineRequiredDocument, 'id'>>
): Promise<DisciplineRequiredDocument> {
  const { rows } = await queryWithTenant<DisciplineRequiredDocument>(
    tenantId,
    `UPDATE discipline_required_documents
     SET category_id = COALESCE($1, category_id),
         level_id = COALESCE($2, level_id),
         document_name = COALESCE($3, document_name),
         template_url = COALESCE($4, template_url),
         description = COALESCE($5, description)
     WHERE id = $6 RETURNING *`,
    [input.category_id, input.level_id, input.document_name, input.template_url, input.description, id],
  );
  if (!rows[0]) throw new NotFoundError('DisciplineRequiredDocument', String(id));
  return rows[0]!;
}

export async function deleteRequiredDocument(tenantId: string, id: number): Promise<void> {
  const { rowCount } = await queryWithTenant(
    tenantId,
    `DELETE FROM discipline_required_documents WHERE id = $1`,
    [id],
  );
  if (!rowCount) throw new NotFoundError('DisciplineRequiredDocument', String(id));
}

// ─── Search ──────────────────────────────────────────────────────────────────

export interface SearchResult {
  behavior: DisciplineBehaviorDetail;
  group: DisciplineBehaviorGroup;
  category: DisciplineCategory;
  levels: DisciplineEducationLevel[];
}

export async function searchBehaviors(tenantId: string, params: SearchParams): Promise<SearchResult[]> {
  const conditions: string[] = ['1=1'];
  const values: unknown[] = [];
  let idx = 1;

  if (params.q) {
    conditions.push(`to_tsvector('indonesian', bd.behavior_text) @@ plainto_tsquery('indonesian', $${idx++})`);
    values.push(params.q);
  }
  if (params.category_id) {
    conditions.push(`bg.category_id = $${idx++}`);
    values.push(params.category_id);
  }
  if (params.level_id) {
    conditions.push(`EXISTS (SELECT 1 FROM discipline_behavior_levels bl WHERE bl.behavior_id = bd.id AND bl.level_id = $${idx++})`);
    values.push(params.level_id);
  }
  if (params.group_id) {
    conditions.push(`bd.group_id = $${idx++}`);
    values.push(params.group_id);
  }

  const { rows } = await queryWithTenant<SearchResult & {
    behavior_id: number;
    group_id: number;
    category_id: number;
    level_id: number;
    level_code: string;
    level_name: string;
    level_sort_order: number;
  }>(
    tenantId,
    `SELECT
       bd.id as behavior_id, bd.behavior_text, bd.group_id,
       bg.category_id, bg.group_name,
       bc.name as category_name, bc.general_description, bc.characteristics as category_characteristics,
       el.id as level_id, el.code as level_code, el.name as level_name, el.sort_order as level_sort_order
     FROM discipline_behavior_details bd
     JOIN discipline_behavior_groups bg ON bg.id = bd.group_id
     JOIN discipline_categories bc ON bc.id = bg.category_id
     JOIN discipline_behavior_levels bl ON bl.behavior_id = bd.id
     JOIN discipline_education_levels el ON el.id = bl.level_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY bc.id, bg.id, bd.id`,
    values,
  );

  // Group by behavior
  const map = new Map<number, SearchResult>();
  for (const r of rows) {
    if (!map.has(r.behavior_id)) {
      map.set(r.behavior_id, {
        behavior: { id: r.behavior_id, group_id: r.group_id, behavior_text: r.behavior_text },
        group: { id: r.group_id, category_id: r.category_id, group_name: r.group_name, description: null },
        category: {
          id: r.category_id,
          name: r.category_name,
          general_description: r.general_description ?? null,
          characteristics: r.category_characteristics ?? null,
          impact_victim: null, impact_perpetrator: null, impact_school: null,
        },
        levels: [],
      });
    }
    const entry = map.get(r.behavior_id)!;
    if (!entry.levels.find(l => l.id === r.level_id)) {
      entry.levels.push({
        id: r.level_id,
        code: r.level_code,
        name: r.level_name,
        sort_order: r.level_sort_order,
      });
    }
  }

  return Array.from(map.values());
}

// ─── Full Handbook Tree ───────────────────────────────────────────────────────
// Returns complete hierarchical data for frontend display

export interface HandbookTreeNode {
  category: DisciplineCategory;
  groups: {
    group: DisciplineBehaviorGroup;
    behaviors: Array<DisciplineBehaviorDetail & { levels: DisciplineEducationLevel[] }>;
  }[];
  handling_guidelines: DisciplineHandlingGuideline[];
  consequence_guidelines: DisciplineConsequenceGuideline[];
  required_documents: DisciplineRequiredDocument[];
}

export async function getFullHandbook(tenantId: string, levelId?: number): Promise<HandbookTreeNode[]> {
  // levelCondition uses $2 for level_id when provided
  const levelCondition = levelId ? `AND EXISTS (
    SELECT 1 FROM discipline_behavior_levels bl
    JOIN discipline_behavior_details bd2 ON bd2.id = bl.behavior_id
    WHERE bd2.group_id = bg.id AND bl.level_id = $2
  )` : '';

  const { rows: categories } = await queryWithTenant<DisciplineCategory>(
    tenantId,
    `SELECT * FROM discipline_categories ORDER BY id`,
  );

  // Only pass params when levelCondition references them
  const groupsParams: unknown[] = levelId ? [tenantId, levelId] : [];
  const { rows: groups } = await queryWithTenant<DisciplineBehaviorGroup>(
    tenantId,
    `SELECT bg.*
     FROM discipline_behavior_groups bg
     JOIN discipline_categories bc ON bc.id = bg.category_id
     ORDER BY bg.id`,
  );

  const behaviorParams: unknown[] = levelId ? [tenantId, levelId] : [];
  const { rows: behaviors } = await queryWithTenant<DisciplineBehaviorDetail & { level_id: number; level_code: string; level_name: string; level_sort_order: number }>(
    tenantId,
    `SELECT bd.*, el.id as level_id, el.code as level_code, el.name as level_name, el.sort_order as level_sort_order
     FROM discipline_behavior_details bd
     JOIN discipline_behavior_groups bg ON bg.id = bd.group_id
     JOIN discipline_behavior_levels bl ON bl.behavior_id = bd.id
     JOIN discipline_education_levels el ON el.id = bl.level_id
     ${levelCondition}
     ORDER BY bd.group_id, bd.id`,
    behaviorParams,
  );

  const { rows: guidelines } = await queryWithTenant<DisciplineHandlingGuideline>(
    tenantId,
    levelId
      ? `SELECT * FROM discipline_handling_guidelines WHERE level_id = $1 ORDER BY category_id, step_number`
      : `SELECT * FROM discipline_handling_guidelines ORDER BY category_id, level_id, step_number`,
    levelId ? [levelId] : [],
  );

  const { rows: consequences } = await queryWithTenant<DisciplineConsequenceGuideline>(
    tenantId,
    levelId
      ? `SELECT * FROM discipline_consequence_guidelines WHERE level_id = $1 ORDER BY category_id, consequence_type`
      : `SELECT * FROM discipline_consequence_guidelines ORDER BY category_id, level_id, consequence_type`,
    levelId ? [levelId] : [],
  );

  const { rows: documents } = await queryWithTenant<DisciplineRequiredDocument>(
    tenantId,
    levelId
      ? `SELECT * FROM discipline_required_documents WHERE level_id = $1 ORDER BY category_id`
      : `SELECT * FROM discipline_required_documents ORDER BY category_id, level_id`,
    levelId ? [levelId] : [],
  );

  // Build tree
  const groupsByCategory = new Map<number, typeof groups>();
  const behaviorsByGroup = new Map<number, typeof behaviors>();

  for (const g of groups) {
    if (!groupsByCategory.has(g.category_id)) groupsByCategory.set(g.category_id, []);
    groupsByCategory.get(g.category_id)!.push(g);
  }

  const seenBehaviorIds = new Set<number>();
  for (const b of behaviors) {
    if (seenBehaviorIds.has(b.id)) continue; // dedupe: same behavior across multiple levels → take first level only
    seenBehaviorIds.add(b.id);
    if (!behaviorsByGroup.has(b.group_id)) behaviorsByGroup.set(b.group_id, []);
    behaviorsByGroup.get(b.group_id)!.push(b);
  }

  return categories.map(cat => {
    const catGroups = groupsByCategory.get(cat.id) ?? [];
    return {
      category: cat,
      groups: catGroups.map(g => ({
        group: g,
        behaviors: (behaviorsByGroup.get(g.id) ?? []).map(b => ({
          id: b.id,
          group_id: b.group_id,
          behavior_text: b.behavior_text,
          levels: [{ id: b.level_id, code: b.level_code, name: b.level_name, sort_order: b.level_sort_order }],
        })),
      })),
      handling_guidelines: guidelines.filter(gl => gl.category_id === cat.id),
      consequence_guidelines: consequences.filter(cg => cg.category_id === cat.id),
      required_documents: documents.filter(rd => rd.category_id === cat.id),
    };
  });
}

export async function exportHandbookData(tenantId: string) {
  const [categories, levels, groups, behaviors, guidelines, consequences, documents] = await Promise.all([
    listCategories(tenantId),
    listEducationLevels(tenantId),
    listBehaviorGroups(tenantId),
    listBehaviorDetails(tenantId),
    listHandlingGuidelines(tenantId),
    listConsequenceGuidelines(tenantId),
    listRequiredDocuments(tenantId),
  ]);
  
  // Get behavior levels for each behavior
  const behaviorsWithLevels = await Promise.all(
    behaviors.map(async (b) => {
      const levels_list = await getBehaviorLevels(tenantId, b.id);
      return { ...b, level_ids: levels_list };
    })
  );
  
  return {
    version: 1,
    exported_at: new Date().toISOString(),
    categories,
    levels,
    groups,
    behaviors: behaviorsWithLevels,
    guidelines,
    consequences,
    documents,
  };
}

export async function importHandbookData(tenantId: string, data: any) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Delete existing data in reverse dependency order
    await client.query(`DELETE FROM discipline_handling_guidelines WHERE true`);
    await client.query(`DELETE FROM discipline_consequence_guidelines WHERE true`);
    await client.query(`DELETE FROM discipline_required_documents WHERE true`);
    await client.query(`DELETE FROM discipline_behavior_levels WHERE true`);
    await client.query(`DELETE FROM discipline_behavior_details WHERE true`);
    await client.query(`DELETE FROM discipline_behavior_groups WHERE true`);
    await client.query(`DELETE FROM discipline_education_levels WHERE true`);
    await client.query(`DELETE FROM discipline_categories WHERE true`);
    
    const results: any = { categories: 0, levels: 0, groups: 0, behaviors: 0, guidelines: 0, consequences: 0, documents: 0 };
    
    // Import categories
    if (data.categories?.length) {
      for (const c of data.categories) {
        const r = await client.query(
          `INSERT INTO discipline_categories (id, name, general_description, characteristics, impact_victim, impact_perpetrator, impact_school, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,now(),now()) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, general_description=EXCLUDED.general_description, characteristics=EXCLUDED.characteristics, impact_victim=EXCLUDED.impact_victim, impact_perpetrator=EXCLUDED.impact_perpetrator, impact_school=EXCLUDED.impact_school, updated_at=now()`,
          [c.id, c.name, c.general_description, c.characteristics, c.impact_victim, c.impact_perpetrator, c.impact_school]
        );
        results.categories++;
      }
    }
    
    // Import levels
    if (data.levels?.length) {
      for (const l of data.levels) {
        await client.query(
          `INSERT INTO discipline_education_levels (id, code, name, sort_order, created_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code, name=EXCLUDED.name, sort_order=EXCLUDED.sort_order`,
          [l.id, l.code, l.name, l.sort_order]
        );
        results.levels++;
      }
    }
    
    // Import groups
    if (data.groups?.length) {
      for (const g of data.groups) {
        await client.query(
          `INSERT INTO discipline_behavior_groups (id, category_id, group_name, description, created_at, updated_at) VALUES ($1,$2,$3,$4,now(),now()) ON CONFLICT (id) DO UPDATE SET category_id=EXCLUDED.category_id, group_name=EXCLUDED.group_name, description=EXCLUDED.description`,
          [g.id, g.category_id, g.group_name, g.description]
        );
        results.groups++;
      }
    }
    
    // Import behaviors
    if (data.behaviors?.length) {
      for (const b of data.behaviors) {
        await client.query(
          `INSERT INTO discipline_behavior_details (id, group_id, behavior_text, created_at, updated_at) VALUES ($1,$2,$3,now(),now()) ON CONFLICT (id) DO UPDATE SET group_id=EXCLUDED.group_id, behavior_text=EXCLUDED.behavior_text`,
          [b.id, b.group_id, b.behavior_text]
        );
        // Insert behavior-level mappings
        if (b.level_ids?.length) {
          for (const lid of b.level_ids) {
            await client.query(
              `INSERT INTO discipline_behavior_levels (behavior_id, level_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
              [b.id, lid]
            );
          }
        }
        results.behaviors++;
      }
    }
    
    // Import guidelines
    if (data.guidelines?.length) {
      for (const g of data.guidelines) {
        await client.query(
          `INSERT INTO discipline_handling_guidelines (id, category_id, level_id, target_type, step_number, guideline_text, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,now(),now()) ON CONFLICT (id) DO UPDATE SET category_id=EXCLUDED.category_id, level_id=EXCLUDED.level_id, target_type=EXCLUDED.target_type, step_number=EXCLUDED.step_number, guideline_text=EXCLUDED.guideline_text`,
          [g.id, g.category_id, g.level_id, g.target_type, g.step_number, g.guideline_text]
        );
        results.guidelines++;
      }
    }
    
    // Import consequences
    if (data.consequences?.length) {
      for (const c of data.consequences) {
        await client.query(
          `INSERT INTO discipline_consequence_guidelines (id, category_id, level_id, consequence_type, consequence_text, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,now(),now()) ON CONFLICT (id) DO UPDATE SET category_id=EXCLUDED.category_id, level_id=EXCLUDED.level_id, consequence_type=EXCLUDED.consequence_type, consequence_text=EXCLUDED.consequence_text`,
          [c.id, c.category_id, c.level_id, c.consequence_type, c.consequence_text]
        );
        results.consequences++;
      }
    }
    
    // Import documents
    if (data.documents?.length) {
      for (const d of data.documents) {
        await client.query(
          `INSERT INTO discipline_required_documents (id, category_id, level_id, document_name, template_url, description, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,now(),now()) ON CONFLICT (id) DO UPDATE SET category_id=EXCLUDED.category_id, level_id=EXCLUDED.level_id, document_name=EXCLUDED.document_name, template_url=EXCLUDED.template_url, description=EXCLUDED.description`,
          [d.id, d.category_id, d.level_id, d.document_name, d.template_url, d.description]
        );
        results.documents++;
      }
    }
    
    await client.query('COMMIT');
    return results;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}