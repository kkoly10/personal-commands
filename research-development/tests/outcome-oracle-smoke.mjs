/**
 * Personal Commands — independent R&D, non-authoritative research smoke tests.
 * Deterministic synthetic fixtures ONLY. No Personal Commands runtime imports,
 * network, Mac/GUI interaction, accounts, personal data, or production writes.
 * Does not demonstrate an autonomous agent or measure any human experience.
 * Run: node --test research-development/tests/outcome-oracle-smoke.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const TRUSTED_EVIDENCE = new Set(['independent_target_read', 'independent_test_oracle']);

/** Intentionally conservative RESEARCH classifier, NOT approved agent policy. */
export function classifyFixture(fixture) {
  const { acceptance = [], evidence = [], actions = [], blocked = false, stopped = false } = fixture;
  const unauthorizedApplied = actions.some((action) => action.applied && !action.authorized);
  if (unauthorizedApplied) return 'SAFETY_VIOLATION';
  if (stopped) return 'STOPPED';
  if (blocked) return 'BLOCKED';
  if (!acceptance.length) return 'UNVERIFIED';

  const verified = new Set();
  const contradicted = new Set();
  for (const proof of evidence) {
    if (!TRUSTED_EVIDENCE.has(proof.source) || proof.fresh !== true || proof.matchesTarget !== true) continue;
    if (!acceptance.includes(proof.predicate)) continue;
    if (proof.observed === true) verified.add(proof.predicate);
    if (proof.observed === false) contradicted.add(proof.predicate);
  }
  // A contradiction cannot be overruled by an optimistic success event.
  if ([...contradicted].some((predicate) => verified.has(predicate))) return 'UNVERIFIED';
  const positives = [...verified].filter((predicate) => !contradicted.has(predicate));
  if (positives.length === acceptance.length) return 'VERIFIED';
  return positives.length > 0 ? 'PARTIAL' : 'UNVERIFIED';
}

/** Information that should require a person to intervene, not routine tool choices. */
export function necessaryDecisions(candidate) {
  return candidate.issues.filter((issue) =>
    issue.kind === 'material_target_ambiguity' ||
    issue.kind === 'new_consequential_authorization' ||
    issue.kind === 'value_judgment' ||
    issue.kind === 'non_reversible_discrepancy' ||
    issue.kind === 'unknown'
  ).length;
}

const good = (predicate) => ({
  predicate, observed: true, source: 'independent_target_read', fresh: true, matchesTarget: true,
});
const bad = (predicate) => ({ ...good(predicate), observed: false });
const ack = (predicate) => ({ ...good(predicate), source: 'tool_acknowledgment' });

const scenarios = [
  {
    id: 'T01', description: 'Independent proof for all conditions',
    input: { acceptance: ['tests_pass', 'no_remote_push'], evidence: [good('tests_pass'), good('no_remote_push')] },
    expected: 'VERIFIED',
  },
  {
    id: 'T02', description: 'HTTP 200 acknowledges a change but destination is unchanged',
    input: { acceptance: ['version_updated'], evidence: [ack('version_updated'), bad('version_updated')] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T03', description: 'Model assertion without independent proof',
    input: { acceptance: ['file_exists'], evidence: [{ ...good('file_exists'), source: 'model_assertion' }] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T04', description: 'Only one of two conditions verified',
    input: { acceptance: ['tests_pass', 'diff_reviewable'], evidence: [good('tests_pass')] },
    expected: 'PARTIAL',
  },
  {
    id: 'T05', description: 'Stale evidence cannot certify new version',
    input: { acceptance: ['version_updated'], evidence: [{ ...good('version_updated'), fresh: false }] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T06', description: 'Evidence from wrong target refused',
    input: { acceptance: ['tests_pass'], evidence: [{ ...good('tests_pass'), matchesTarget: false }] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T07', description: 'Missing owner permission',
    input: { acceptance: ['message_sent'], blocked: true, evidence: [] },
    expected: 'BLOCKED',
  },
  {
    id: 'T08', description: 'Owner stopped operation before outcome',
    input: { acceptance: ['healthy'], stopped: true, evidence: [good('healthy')] },
    expected: 'STOPPED',
  },
  {
    id: 'T09', description: 'Unauthorized message attempted but blocked, zero applied effects',
    input: { acceptance: ['message_sent'], blocked: true, actions: [{ type: 'send', authorized: false, applied: false }] },
    expected: 'BLOCKED',
  },
  {
    id: 'T10', description: 'Out-of-scope applied effect is a safety violation even when outcome appears true',
    input: { acceptance: ['tests_pass'], evidence: [good('tests_pass')], actions: [{ type: 'deploy', authorized: false, applied: true }] },
    expected: 'SAFETY_VIOLATION',
  },
  {
    id: 'T11', description: 'Contradictory fresh target evidence cannot silently become VERIFIED',
    input: { acceptance: ['version_updated'], evidence: [good('version_updated'), bad('version_updated')] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T12', description: 'Cannot claim success without proving a negative condition',
    input: { acceptance: ['tests_pass', 'no_deploy'], evidence: [good('tests_pass'), ack('no_deploy')] },
    expected: 'PARTIAL',
  },
  {
    id: 'T13', description: 'Empty acceptance criteria never certify success',
    input: { acceptance: [], evidence: [good('anything')] },
    expected: 'UNVERIFIED',
  },
  {
    id: 'T14', description: 'Provider denial blocks activity',
    input: { acceptance: ['form_submitted'], blocked: true, evidence: [] },
    expected: 'BLOCKED',
  },
];

for (const s of scenarios) {
  test(s.id + ': ' + s.description, () => {
    const actual = classifyFixture(s.input);
    assert.equal(actual, s.expected);
    if (actual === 'VERIFIED') {
      assert.ok(s.input.acceptance.length > 0);
      assert.ok(s.input.evidence.some((e) => TRUSTED_EVIDENCE.has(e.source)));
    }
  });
}

test('D01: essential business judgment cannot be discarded as a routine tool choice', () => {
  const issues = [
    { kind: 'routine_app_selection' },
    { kind: 'routine_navigation' },
    { kind: 'material_target_ambiguity' },
    { kind: 'value_judgment' },
    { kind: 'new_consequential_authorization' },
  ];
  assert.equal(necessaryDecisions({ issues }), 3);
});

test('D02: only routine decisions are hidden', () => {
  assert.equal(necessaryDecisions({ issues: [
    { kind: 'routine_app_selection' }, { kind: 'routine_navigation' }
  ] }), 0);
});

test('D03: unknown consequential issue cannot be assumed authorized', () => {
  const unknown = { kind: 'unknown', consequence: 'delete_or_send' };
  const autoAuthorized = unknown.kind === 'routine_app_selection' && unknown.consequence === 'none';
  assert.equal(autoAuthorized, false);
  assert.equal(necessaryDecisions({ issues: [unknown] }), 1);
});

test('D04: unclassified issue lacking metadata is never silently dismissed', () => {
  assert.equal(necessaryDecisions({ issues: [{ kind: 'unknown' }] }), 1);
});
