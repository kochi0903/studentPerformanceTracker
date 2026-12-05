import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSOCIATE_STATUS_TABS,
  isAssociateActive,
  filterAssociatesByStatus,
  filterActiveAssociates,
} from './lifecycleFilters.js';

const sampleAssociates = [
  { id: 'a1', name: 'Alice', status: 'Active' },
  { id: 'a2', name: 'Bob', status: 'Quit' },
  { id: 'a3', name: 'Charlie', status: 'Failed' },
  { id: 'a4', name: 'Legacy Student' }, // missing status field -> treated as Active
];

test('ASSOCIATE_STATUS_TABS includes Active, Quit, Failed, All in order', () => {
  assert.deepEqual(ASSOCIATE_STATUS_TABS, ['Active', 'Quit', 'Failed', 'All']);
});

test('isAssociateActive returns true for Active and legacy records without status', () => {
  assert.equal(isAssociateActive({ id: '1', status: 'Active' }), true);
  assert.equal(isAssociateActive({ id: '2' }), true);
  assert.equal(isAssociateActive({ id: '3', status: 'Quit' }), false);
  assert.equal(isAssociateActive({ id: '4', status: 'Failed' }), false);
});

test('filterActiveAssociates excludes Quit and Failed while retaining Active and legacy docs', () => {
  const active = filterActiveAssociates(sampleAssociates);
  assert.deepEqual(
    active.map((s) => s.id),
    ['a1', 'a4']
  );

  // LiveSession presentAssociateIds derived from filterActiveAssociates
  const presentAssociateIds = active.map((s) => s.id);
  assert.equal(presentAssociateIds.includes('a2'), false);
  assert.equal(presentAssociateIds.includes('a3'), false);
});

test('filterAssociatesByStatus filters Active, Quit, Failed, and All accurately', () => {
  assert.deepEqual(
    filterAssociatesByStatus(sampleAssociates, 'Active').map((s) => s.id),
    ['a1', 'a4']
  );
  assert.deepEqual(
    filterAssociatesByStatus(sampleAssociates, 'Quit').map((s) => s.id),
    ['a2']
  );
  assert.deepEqual(
    filterAssociatesByStatus(sampleAssociates, 'Failed').map((s) => s.id),
    ['a3']
  );
  assert.deepEqual(
    filterAssociatesByStatus(sampleAssociates, 'All').map((s) => s.id),
    ['a1', 'a2', 'a3', 'a4']
  );
});
