import { DINING_JOBS } from './jobs.js';
import { wellFormedPrefix } from '../text/unicode.js';

export const CONTEXT_VERSION = 'dining-context-3';
// Same input enums as reaction_catalog_v1; these are not inferred preferences.
export const CONTEXT_OPTIONS = {
  occasion: ['ROUTINE_MEAL', 'DATE', 'CELEBRATION', 'FRIENDS_MEETUP', 'FAMILY_MEAL', 'BUSINESS_MEAL', 'WORK_STUDY_SESSION', 'TRAVEL_STOP', 'OTHER_SPECIFIED', 'UNSPECIFIED'],
  partyContext: ['SOLO', 'PARTNER_OR_DATE', 'FRIENDS', 'FAMILY', 'COLLEAGUES', 'CLIENTS_OR_GUESTS', 'MIXED', 'OTHER_SPECIFIED', 'UNSPECIFIED'],
  daypart: ['BREAKFAST', 'BRUNCH', 'LUNCH', 'AFTERNOON', 'DINNER', 'LATE_NIGHT', 'OTHER_SPECIFIED', 'UNSPECIFIED'],
  serviceMode: ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'OTHER_SPECIFIED', 'UNSPECIFIED'],
  trigger: ['HUNGER', 'TIME_PRESSURE', 'AVOID_COOKING', 'RELATIONSHIP_CONNECTION', 'SPECIAL_OCCASION', 'DECOMPRESSION', 'CURIOSITY', 'HOSTING_RESPONSIBILITY', 'FAMILY_COORDINATION', 'DIETARY_REQUIREMENT', 'WORKSPACE_NEED', 'HABIT', 'RECOMMENDATION_EXPOSURE', 'OTHER_SPECIFIED', 'UNSPECIFIED'],
};
export const CONSTRAINT_KINDS = ['PET_ACCESS', 'GROUP_SEATING', 'ACCESSIBILITY', 'DIETARY', 'EXPERIENCE', 'OTHER_SPECIFIED'];
export const TRANSPORT_MODES = ['WALK', 'PUBLIC_TRANSPORT', 'DRIVE', 'CYCLE', 'OTHER_SPECIFIED', 'UNSPECIFIED'];
const text = (v, max = 400) => typeof v === 'string' ? wellFormedPrefix(v.trim(), max) : '';
const list = (v) => Array.isArray(v) ? v : [];
const strings = (v) => list(v).map((x) => text(x, 150)).filter(Boolean).slice(0, 10);
const supplied = (v) => v !== undefined && v !== null && v !== '';
const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(v);
const number = (v, max) => supplied(v) && ['number', 'string'].includes(typeof v) &&
  Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= max ? Number(v) : null;
const routeSourceUrl = (value) => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 600)
      return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
};
export const validDiningDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
export function melbourneDate(instant = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
const validTime = (v) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
export const diningJobId = (v) => Object.hasOwn(DINING_JOBS, v ?? '') || v === 'OTHER_SPECIFIED' ? v : null;

/** Map explicit goal instances without fusing distinct goals that share a Job. */
export function contextExtension(source, legacy) {
  const explicitGoals = Array.isArray(source.goals);
  const goals = explicitGoals ? source.goals.slice(0, 8).map((g) => ({
    id: text(g?.id, 64), jobId: diningJobId(g?.jobId), description: text(g?.description),
    successCriterion: text(g?.successCriterion), mustPass: g?.mustPass === true,
  })) : legacy.primaryJob ? [{ id: 'primary', jobId: legacy.primaryJob,
    description: legacy.goal, successCriterion: legacy.goal, mustPass: false }] : [];
  const primaryGoalId = supplied(source.primaryGoalId) ? text(source.primaryGoalId, 64) : goals[0]?.id ?? null;
  const primary = goals.find((g) => g.id === primaryGoalId);
  const enums = Object.fromEntries(Object.entries(CONTEXT_OPTIONS).map(([key, values]) =>
    [key, values.includes(source[key]) ? source[key] : 'UNSPECIFIED']));
  return {
    schemaVersion: CONTEXT_VERSION,
    ...enums,
    contextDetails: Object.fromEntries(Object.keys(CONTEXT_OPTIONS).map((key) => [key, text(source.contextDetails?.[key], 200)])),
    primaryGoalId, goals,
    primaryJob: primary?.jobId ?? legacy.primaryJob,
    goal: primary?.description ?? legacy.goal,
    dateLocal: validDiningDate(source.dateLocal) ? source.dateLocal : null,
    latestEndDateLocal: validDiningDate(source.latestEndDateLocal) ? source.latestEndDateLocal : null,
    latestEndTimeLocal: validTime(source.latestEndTimeLocal) ? source.latestEndTimeLocal : null,
    maxDurationMinutes: number(source.maxDurationMinutes, 1440),
    maxTravelMinutes: number(source.maxTravelMinutes, 1440),
    maxDistanceMetres: number(source.maxDistanceMetres, 100000),
    travelOrigin: text(source.travelOrigin, 150),
    transportMode: TRANSPORT_MODES.includes(source.transportMode) ? source.transportMode : 'UNSPECIFIED',
    transportDetail: text(source.transportDetail, 200),
    routeAssumptions: list(source.routeAssumptions).slice(0, 10).map(row => ({
      id: text(row?.id, 64), venueId: text(row?.venueId, 64),
      origin: text(row?.origin, 150),
      transportMode: TRANSPORT_MODES.includes(row?.transportMode) ? row.transportMode : 'UNSPECIFIED',
      distanceMetres: number(row?.distanceMetres, 100000),
      travelMinutes: number(row?.travelMinutes, 1440),
      sourceUrl: routeSourceUrl(row?.sourceUrl),
      observedOn: validDiningDate(row?.observedOn) ? row.observedOn : null,
      validOn: validDiningDate(row?.validOn) ? row.validOn : null,
      validAt: validTime(row?.validAt) ? row.validAt : null,
      status: 'USER_SUBMITTED_UNVERIFIED',
    })),
    participants: list(source.participants).slice(0, 30).map((p) => ({ id: text(p?.id, 64), label: text(p?.label, 80),
      dietaryRestrictions: strings(p?.dietaryRestrictions), experienceRedlines: strings(p?.experienceRedlines), preferences: strings(p?.preferences) })),
    constraints: list(source.constraints).slice(0, 12).map((c) => ({ id: text(c?.id, 64),
      kind: CONSTRAINT_KINDS.includes(c?.kind) ? c.kind : null, description: text(c?.description),
      mustPass: c?.mustPass === true, participantIds: strings(c?.participantIds) })),
  };
}

/** Invalid supplied values and contradictions remain visible; no guessing a repair. */
export function contextProblems(raw, context) {
  raw = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const issues = [];
  const add = (path, code) => issues.push({ path, code });
  const checkText = (value, path, max) => {
    if (supplied(value) && (typeof value !== 'string' || value.trim().length > max)) add(path, 'INVALID_TEXT_LENGTH');
  };
  const checkStrings = (value, path, max = 10, length = 150) => {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > max) { add(path, 'INVALID_CONTEXT_LIST'); return; }
    value.forEach((v, i) => checkText(v, `${path}.${i}`, length));
  };
  if (!context.primaryJob) add('primaryJob', 'PRIMARY_JOB_REQUIRED');
  for (const [key, values] of Object.entries(CONTEXT_OPTIONS)) {
    if (supplied(raw[key]) && !values.includes(raw[key])) add(key, 'UNKNOWN_CONTEXT_VALUE');
    if (context[key] === 'OTHER_SPECIFIED' && !context.contextDetails?.[key]) add(`contextDetails.${key}`, 'OTHER_CONTEXT_DETAIL_REQUIRED');
  }
  if (supplied(raw.transportMode) && !TRANSPORT_MODES.includes(raw.transportMode)) add('transportMode', 'UNKNOWN_CONTEXT_VALUE');
  if (context.transportMode === 'OTHER_SPECIFIED' && !context.transportDetail) add('transportDetail', 'OTHER_CONTEXT_DETAIL_REQUIRED');
  for (const key of ['city', 'timezone', 'currency'])
    if (supplied(raw[key]) && raw[key] !== context[key]) add(key, 'UNSUPPORTED_LOCATION_CONTEXT');
  for (const key of ['budgetHard']) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') add(key, 'BOOLEAN_REQUIRED');
  for (const [key, max] of [['goal', 400], ['notes', 500], ['area', 80], ['travelOrigin', 150], ['transportDetail', 200]]) checkText(raw[key], key, max);
  for (const key of ['dietaryRestrictions', 'experienceRedlines', 'cuisines']) checkStrings(raw[key], key, 10, 100);
  for (const key of Object.keys(CONTEXT_OPTIONS)) checkText(raw.contextDetails?.[key], `contextDetails.${key}`, 200);
  for (const key of ['dateLocal', 'latestEndDateLocal'])
    if (supplied(raw[key]) && !validDiningDate(raw[key])) add(key, 'INVALID_CALENDAR_DATE');
  for (const key of ['timeLocal', 'latestEndTimeLocal'])
    if (supplied(raw[key]) && !validTime(raw[key])) add(key, 'INVALID_LOCAL_TIME');
  for (const [key, max] of [['partySize', 30],
    ['budgetPerPerson', context.currency === 'AUD' ? 2000 : 10000000],
    ['maxDurationMinutes', 1440], ['maxTravelMinutes', 1440], ['maxDistanceMetres', 100000]]) {
    const value = number(raw[key], max);
    if (supplied(raw[key]) && (value === null || key !== 'budgetPerPerson' && !Number.isInteger(value))) add(key, 'INVALID_POSITIVE_AMOUNT');
  }
  if (context.budgetHard && !context.budgetPerPerson) add('budgetPerPerson', 'FIRM_BUDGET_AMOUNT_REQUIRED');
  if (context.partyContext === 'SOLO' && context.partySize > 1) add('partyContext', 'SOLO_PARTY_SIZE_CONFLICT');
  if (context.dateLocal && context.timeLocal && context.latestEndTimeLocal) {
    const start = `${context.dateLocal}T${context.timeLocal}`;
    const end = `${context.latestEndDateLocal ?? context.dateLocal}T${context.latestEndTimeLocal}`;
    if (end <= start) add('latestEndTimeLocal', 'END_MUST_FOLLOW_START');
  }
  if (context.latestEndDateLocal && context.dateLocal && context.latestEndDateLocal < context.dateLocal)
    add('latestEndDateLocal', 'END_DATE_PRECEDES_ARRIVAL');
  if ((context.maxDistanceMetres || context.maxTravelMinutes) && !context.travelOrigin) add('travelOrigin', 'TRAVEL_ORIGIN_REQUIRED');
  if (raw.routeAssumptions !== undefined &&
    (!Array.isArray(raw.routeAssumptions) || raw.routeAssumptions.length > 10))
    add('routeAssumptions', 'INVALID_ROUTE_LIST');
  if (new Set(context.routeAssumptions.map(row => row.venueId)).size !== context.routeAssumptions.length)
    add('routeAssumptions', 'DUPLICATE_ROUTE_VENUE');
  if (new Set(context.routeAssumptions.map(row => row.id)).size !== context.routeAssumptions.length)
    add('routeAssumptions', 'DUPLICATE_ROUTE_ID');
  for (const [i, route] of context.routeAssumptions.entries()) {
    const path = `routeAssumptions.${i}`;
    const original = raw.routeAssumptions?.[i] ?? {};
    if (!id(route.id) || !id(route.venueId) || !id(original.id) || !id(original.venueId))
      add(path, 'INVALID_ROUTE_ID');
    checkText(original.origin, `${path}.origin`, 150);
    if (!context.maxDistanceMetres && !context.maxTravelMinutes)
      add(path, 'ROUTE_LIMIT_REQUIRED');
    if (!context.travelOrigin || route.origin !== context.travelOrigin)
      add(path, 'ROUTE_ORIGIN_MISMATCH');
    if (context.transportMode === 'UNSPECIFIED' ||
      route.transportMode !== context.transportMode || context.serviceMode === 'DELIVERY')
      add(path, 'ROUTE_MODE_MISMATCH');
    if (supplied(original.distanceMetres) &&
      (!Number.isInteger(Number(original.distanceMetres)) || number(original.distanceMetres, 100000) === null) ||
      supplied(original.travelMinutes) &&
      (!Number.isInteger(Number(original.travelMinutes)) || number(original.travelMinutes, 1440) === null) ||
      context.maxDistanceMetres && !Number.isInteger(route.distanceMetres) ||
      context.maxTravelMinutes && !Number.isInteger(route.travelMinutes) ||
      route.distanceMetres !== null && !Number.isInteger(route.distanceMetres) ||
      route.travelMinutes !== null && !Number.isInteger(route.travelMinutes))
      add(path, 'INVALID_ROUTE_AMOUNT');
    if (!route.sourceUrl) add(path, 'INVALID_ROUTE_SOURCE');
    if (!route.observedOn || route.observedOn > melbourneDate()) add(path, 'INVALID_ROUTE_DATE');
    if (supplied(original.validOn) && !validDiningDate(original.validOn) ||
      supplied(original.validAt) && !validTime(original.validAt))
      add(path, 'INVALID_ROUTE_SLOT');
    const exactSlot = context.dateLocal && context.timeLocal;
    if (route.validOn !== (exactSlot ? context.dateLocal : null) ||
      route.validAt !== (exactSlot ? context.timeLocal : null))
      add(path, 'ROUTE_SLOT_MISMATCH');
    if (original.status !== undefined && original.status !== 'USER_SUBMITTED_UNVERIFIED')
      add(path, 'INVALID_ROUTE_VERIFICATION');
  }
  const goals = list(context.goals);
  if (raw.goals !== undefined && (!Array.isArray(raw.goals) || raw.goals.length > 8)) add('goals', 'INVALID_GOAL_LIST');
  if (!goals.length) add('goals', 'GOAL_REQUIRED');
  if (new Set(goals.map((g) => g.id)).size !== goals.length) add('goals', 'DUPLICATE_GOAL_ID');
  for (const [i, g] of goals.entries()) {
    if (!id(g.id) || !g.jobId || !g.description || !g.successCriterion) add(`goals.${i}`, 'COMPLETE_GOAL_REQUIRED');
    if (g.jobId === 'SPECIFIC_CRAVING' &&
      g.description === DINING_JOBS.SPECIFIC_CRAVING[2] &&
      g.successCriterion === DINING_JOBS.SPECIFIC_CRAVING[2])
      add(`goals.${i}.description`, 'SPECIFIC_CRAVING_DETAIL_REQUIRED');
    const original = raw.goals?.[i];
    if (original && !id(original.id)) add(`goals.${i}.id`, 'STABLE_ID_REQUIRED');
    checkText(original?.description, `goals.${i}.description`, 400);
    checkText(original?.successCriterion, `goals.${i}.successCriterion`, 400);
    if (raw.goals?.[i]?.mustPass !== undefined && typeof raw.goals[i].mustPass !== 'boolean') add(`goals.${i}.mustPass`, 'BOOLEAN_REQUIRED');
  }
  const primary = goals.find((g) => g.id === context.primaryGoalId);
  if (!primary) add('primaryGoalId', 'PRIMARY_GOAL_REFERENCE_REQUIRED');
  if (primary && supplied(raw.primaryJob) && diningJobId(raw.primaryJob) !== primary.jobId) add('primaryJob', 'PRIMARY_JOB_GOAL_CONFLICT');
  if (primary && supplied(raw.goal) && text(raw.goal) !== primary.description && raw.goals !== undefined)
    add('goal', 'PRIMARY_DESCRIPTION_CONFLICT');
  for (const [key, max] of [['participants', 30], ['constraints', 12]]) {
    if (raw[key] !== undefined && (!Array.isArray(raw[key]) || raw[key].length > max)) add(key, 'INVALID_CONTEXT_LIST');
    const rows = list(context[key]);
    if (new Set(rows.map((r) => r.id)).size !== rows.length) add(key, 'DUPLICATE_CONTEXT_ID');
    rows.forEach((r, i) => { if (!id(r.id) || !id(raw[key]?.[i]?.id ?? r.id)) add(`${key}.${i}.id`, 'STABLE_ID_REQUIRED'); });
  }
  if (supplied(raw.primaryGoalId) && !id(raw.primaryGoalId)) add('primaryGoalId', 'STABLE_ID_REQUIRED');
  for (const [i, p] of context.participants.entries()) {
    if (!p.label) add(`participants.${i}.label`, 'PARTICIPANT_LABEL_REQUIRED');
    checkText(raw.participants?.[i]?.label, `participants.${i}.label`, 80);
    for (const key of ['dietaryRestrictions', 'experienceRedlines', 'preferences']) checkStrings(raw.participants?.[i]?.[key], `participants.${i}.${key}`);
  }
  if (context.partySize && context.participants.length > context.partySize) add('participants', 'PARTICIPANTS_EXCEED_PARTY_SIZE');
  for (const [i, c] of context.constraints.entries()) {
    checkText(raw.constraints?.[i]?.description, `constraints.${i}.description`, 400);
    checkStrings(raw.constraints?.[i]?.participantIds, `constraints.${i}.participantIds`);
    if (!c.kind || !c.description) add(`constraints.${i}`, 'CONSTRAINT_DETAIL_REQUIRED');
    if (raw.constraints?.[i]?.mustPass !== undefined && typeof raw.constraints[i].mustPass !== 'boolean') add(`constraints.${i}.mustPass`, 'BOOLEAN_REQUIRED');
    if (c.participantIds.some((id) => !context.participants.some((p) => p.id === id))) add(`constraints.${i}.participantIds`, 'UNKNOWN_PARTICIPANT_REFERENCE');
  }
  return issues;
}

export function intentGoals(context) {
  return Array.isArray(context.goals) ? context.goals : [{ id: 'primary', jobId: context.primaryJob,
    description: context.goal, successCriterion: context.goal, mustPass: false }];
}
