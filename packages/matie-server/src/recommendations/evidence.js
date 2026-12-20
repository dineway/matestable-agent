import { culinaryContextSchema, mealBoundaryRequirements } from "@matestable/matie-contracts/culinary-context";
import { plainText } from '@matestable/matie-contracts/dining/venue';
import { intentGoals } from '@matestable/matie-contracts/dining/context';

export const SEMANTIC_MEAL_VERSION = 'matestable-semantic-meal-1';
export const COMPLETE_EVIDENCE_VERSION = 'complete-public-evidence-1';
export const COMPLETE_MODEL_INPUT_VERSION = 'decision-venue-complete-1';
export const COMPLETE_SCREEN_MAX_CHARACTERS = 55000;
export const SEMANTIC_REQUIREMENTS_VERSION = 'grounded-meal-requirements-2';
export const usesSemanticRequirements = version => ['grounded-meal-requirements-1', SEMANTIC_REQUIREMENTS_VERSION].includes(version);

/** Remove repeated JSON keys, retaining every menu value and its qualification. */
export function modelEvidenceText(source) {
  if (source.id !== 'catalog:menu' && !source.id.endsWith(':catalog:menu')) return source.text;
  const categories = JSON.parse(source.text);
  const columns = [...new Set(categories.flatMap(category => category.items.flatMap(item => Object.keys(item))))];
  return JSON.stringify({ item_columns: columns, categories: categories.map(({ items, ...category }) => ({
    ...category, items: items.map(item => columns.map(key => item[key] ?? null)),
  })) });
}

export function mealAssessmentGoals(snapshot, { includePrivateTaste = true } = {}) {
  const goals = [...intentGoals(snapshot.context)];
  if (includePrivateTaste && snapshot.profile?.privateTaste) {
    const taste = culinaryContextSchema.parse(snapshot.profile.privateTaste);
    const requirements = mealBoundaryRequirements(taste, { budgetPresent: Boolean(snapshot.context.budgetPerPerson),
      budgetOccasion: snapshot.context.occasion === 'CELEBRATION' ? 'celebration' : 'everyday' });
    goals.push(...requirements.map(item => ({ id: item.id, jobId: 'OTHER_SPECIFIED', mustPass: item.essential,
      description: item.description, successCriterion: item.successCriterion, assessmentKind: 'REQUIREMENT',
      currentConfirmation: item.currentConfirmation, privateTaste: true })));
  }
  if (snapshot.evidenceVersion !== COMPLETE_EVIDENCE_VERSION) return goals;
  const needs = [
    ...(snapshot.context.dietaryRestrictions ?? []).map(description => ({ description, participant: null })),
    ...(snapshot.context.participants ?? []).flatMap(person => (person.dietaryRestrictions ?? []).map(description => ({ description, participant: person.label || person.id }))),
    ...(snapshot.context.constraints ?? []).filter(row => row.kind === 'DIETARY' && row.mustPass)
      .map(row => ({ description: row.description, participant: null })),
  ];
  const used = new Set(goals.map(goal => goal.id));
  for (const [index, need] of needs.entries()) {
    let id = `dietary_requirement_${index}`;
    while (used.has(id)) id += '_';
    used.add(id);
    goals.push({ id, jobId: 'DIETARY_COMPATIBILITY', mustPass: true,
      ...(snapshot.requirementsVersion === SEMANTIC_REQUIREMENTS_VERSION ? { assessmentKind: 'REQUIREMENT' } : {}),
      description: `${need.participant ? `${need.participant}: ` : ''}${need.description}`,
      successCriterion: 'Assess this stated dietary need in the requested meal context. Published options may support a menu preference, but do not establish allergen handling or cross-contact safety.' });
  }
  if (!usesSemanticRequirements(snapshot.requirementsVersion)) return goals;
  const context = snapshot.context;
  const add = (id, description, successCriterion) => {
    while (used.has(id)) id += '_';
    used.add(id);
    goals.push({ id, jobId: 'OTHER_SPECIFIED', mustPass: true, description, successCriterion,
      ...(snapshot.requirementsVersion === SEMANTIC_REQUIREMENTS_VERSION ? { assessmentKind: 'REQUIREMENT' } : {}) });
  };
  for (const constraint of context.constraints ?? []) if (constraint.mustPass && constraint.kind !== 'DIETARY') {
    const people = (constraint.participantIds ?? []).map(id => context.participants?.find(person => person.id === id)?.label || id);
    add(`constraint_${constraint.id}`, `${people.length ? people.join(', ') + ': ' : ''}${constraint.description}`,
      'Assess this explicit requirement under the complete request. Unknown is not satisfied. Match the actual subject, scope and conditions of the published source.');
  }
  const restrictions = [
    ...(context.experienceRedlines ?? []).map(description => ({ description })),
    ...(context.participants ?? []).flatMap(person => (person.experienceRedlines ?? []).map(description => ({ description, person: person.label || person.id }))),
  ];
  restrictions.forEach((restriction, index) => add(`experience_requirement_${index}`,
    `${restriction.person ? restriction.person + ': ' : ''}${restriction.description}`,
    'This is an experience restriction. Respect its stated negation and exceptions; mentioning the unwanted experience does not satisfy it.'));
  if (context.dateLocal && context.timeLocal) add('opening_requirement', `Open on ${context.dateLocal} at ${context.timeLocal}`,
    'Published hours may support a plan under their stated schedule, but are not live confirmation. Retain date-specific exceptions. A requirement for confirmed current availability cannot be satisfied by a usual weekly pattern.');
  if (['TAKEAWAY', 'DELIVERY', 'OTHER_SPECIFIED'].includes(context.serviceMode)) add('service_requirement',
    { TAKEAWAY: 'Takeaway service', DELIVERY: 'Delivery service', OTHER_SPECIFIED: context.contextDetails?.serviceMode || 'The requested service mode' }[context.serviceMode],
    'Require explicit source support for the requested service. Do not infer delivery from takeaway, seating or a menu.');
  if (context.partySize > 6) add('group_requirement', `Seating for ${context.partySize} people`,
    'Assess published capacity for this party. Capacity does not confirm an available reservation or permission to combine tables.');
  if (context.maxDurationMinutes) add('duration_requirement', `Complete the meal within ${context.maxDurationMinutes} minutes`,
    'Require evidence for this duration in the requested circumstances. A generic quick-service label does not establish a precise duration or current queue.');
  if (context.latestEndTimeLocal) add('finish_requirement', `Finish by ${context.latestEndTimeLocal}${context.latestEndDateLocal ? ' on ' + context.latestEndDateLocal : ''}`,
    'This is an explicit finish deadline. Consider arrival and duration when supplied; do not invent them or infer that opening hours guarantee completion by the deadline.');
  return goals;
}

/** Every authorized field reaches assessment; reading order is not relevance. */
export function completeVenueEvidence(venue) {
  const sources = new Map((venue.evidence ?? []).filter(row => row.id && plainText(row.text).trim())
    .map(row => [row.id, { ...row, text: plainText(row.text),
      scope: row.scope ?? 'PUBLISHED_OR_ARCHIVED_MATERIAL_NOT_CURRENT_VERIFICATION' }]));
  for (const [field, value] of [['description', venue.description], ['highlights', venue.highlights],
    ['advantages', venue.sections?.advantages], ['popular_items', venue.sections?.popular_items], ['tips', venue.sections?.tips]]) {
    const text = plainText(value);
    if (text && !sources.has(`cms:${field}`)) sources.set(`cms:${field}`, { id: `cms:${field}`, text,
      sourceType: 'PUBLISHED_CMS_CONTENT', scope: 'PUBLISHED_INFORMATION_NOT_CURRENT_VERIFICATION' });
  }
  if (venue.hours?.raw) sources.set('catalog:hours', { id: 'catalog:hours',
    text: typeof venue.hours.raw === 'string' ? venue.hours.raw : JSON.stringify(venue.hours.raw),
    sourceType: 'PUBLISHED_CMS_CONTENT', scope: 'PUBLISHED_HOURS_NOT_CURRENT_AVAILABILITY' });
  if (venue.menu?.categories?.length) sources.set('catalog:menu', { id: 'catalog:menu', text: JSON.stringify(venue.menu.categories),
    sourceType: 'PUBLISHED_CMS_CONTENT', scope: 'ARCHIVED_MENU_NOT_CURRENT_AVAILABILITY_OR_MEAL_TOTAL' });
  return [...sources.values()];
}
