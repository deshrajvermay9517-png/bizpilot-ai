import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { classifyFormError, executeFormSubmit } from '../src/lib/form-errors';
import ErrorBoundary from '../src/components/ui/ErrorBoundary';

test('classifyFormError handles authentication and session errors', () => {
  const fromMessage = classifyFormError(new Error('User not authenticated'), 'lead');
  assert.equal(fromMessage.kind, 'auth');
  assert.match(fromMessage.message, /session has expired/i);

  const fromCode = classifyFormError({ code: 'PGRST301', message: 'JWT expired' }, 'invoice');
  assert.equal(fromCode.kind, 'auth');
});

test('classifyFormError handles RLS policy and permission errors', () => {
  const rlsError = {
    code: '42501',
    message: 'new row violates row-level security policy for table "leads"',
    details: '',
    hint: '',
  };
  const classified = classifyFormError(rlsError, 'lead');
  assert.equal(classified.kind, 'permission');
  assert.equal(classified.message, 'Permission denied. You do not have access to save this lead.');

  const loadPerm = classifyFormError({ status: 403, message: 'Forbidden' }, 'lead', { action: 'load' });
  assert.equal(loadPerm.kind, 'permission');
  assert.equal(loadPerm.message, 'Permission denied. You do not have access to load leads.');
});

test('classifyFormError handles network, timeout, and offline errors', () => {
  const fetchErr = classifyFormError(new TypeError('Failed to fetch'), 'lead');
  assert.equal(fetchErr.kind, 'network');
  assert.match(fetchErr.message, /Network error while saving lead/i);

  const offlineErr = classifyFormError(new Error('Unknown'), 'appointment', { isOffline: true });
  assert.equal(offlineErr.kind, 'network');
  assert.match(offlineErr.message, /Network error while saving appointment/i);

  const loadNetwork = classifyFormError(new Error('NetworkError when attempting to fetch resource.'), 'lead', {
    action: 'load',
  });
  assert.equal(loadNetwork.kind, 'network');
  assert.match(loadNetwork.message, /Network error while loading leads/i);
});

test('classifyFormError handles duplicate and foreign-key reference errors', () => {
  const dupInvoice = classifyFormError({ code: '23505', message: 'duplicate key value' }, 'invoice');
  assert.equal(dupInvoice.kind, 'duplicate');
  assert.match(dupInvoice.message, /invoice with this number already exists/i);

  const dupLead = classifyFormError({ code: '23505', message: 'duplicate key value' }, 'lead');
  assert.equal(dupLead.kind, 'duplicate');
  assert.match(dupLead.message, /lead with these details already exists/i);

  const fkErr = classifyFormError({ code: '23503', message: 'violates foreign key constraint' }, 'appointment');
  assert.equal(fkErr.kind, 'reference');
  assert.match(fkErr.message, /selected lead could not be found/i);
});

test('classifyFormError handles validation errors without leaking internal SQL details', () => {
  const sqlValidation = classifyFormError(
    {
      code: '23502',
      message: 'null value in column "phone" of relation "leads" violates not-null constraint',
    },
    'lead'
  );
  assert.equal(sqlValidation.kind, 'validation');
  assert.equal(sqlValidation.message.includes('relation "leads"'), false);
  assert.equal(
    sqlValidation.message,
    'Please check your lead details — one or more fields failed validation.'
  );

  const cleanValidation = classifyFormError(new Error('Phone number must be 10 digits'), 'lead');
  assert.equal(cleanValidation.kind, 'validation');
  assert.equal(cleanValidation.message, 'Validation error: Phone number must be 10 digits');
});

test('classifyFormError handles server and unknown errors safely', () => {
  const serverErr = classifyFormError({ status: 503, message: 'Service Unavailable' }, 'invoice');
  assert.equal(serverErr.kind, 'server');
  assert.match(serverErr.message, /Server error while saving invoice/i);

  const unknownEmpty = classifyFormError(null, 'lead');
  assert.equal(unknownEmpty.kind, 'unknown');
  assert.equal(unknownEmpty.message, 'Failed to save lead. Please try again.');
});

test('executeFormSubmit handles sync, async, throwing, and rejecting callbacks', async () => {
  const syncOk = await executeFormSubmit(() => undefined, 'lead');
  assert.deepEqual(syncOk, { ok: true });

  const asyncOk = await executeFormSubmit(async () => {
    await Promise.resolve();
  }, 'lead');
  assert.deepEqual(asyncOk, { ok: true });

  const syncThrow = await executeFormSubmit(() => {
    throw new TypeError('Failed to fetch');
  }, 'lead');
  assert.equal(syncThrow.ok, false);
  assert.equal(syncThrow.error?.kind, 'network');

  const asyncReject = await executeFormSubmit(async () => {
    throw { code: '42501', message: 'permission denied for table leads' };
  }, 'lead');
  assert.equal(asyncReject.ok, false);
  assert.equal(asyncReject.error?.kind, 'permission');
});

test('ErrorBoundary captures render errors and renders recoverable fallback UI', () => {
  const healthyHtml = renderToStaticMarkup(
    React.createElement(
      ErrorBoundary,
      { title: 'Form error' },
      React.createElement('p', null, 'Lead Form Ready')
    )
  );
  assert.match(healthyHtml, /Lead Form Ready/);

  const errorState = ErrorBoundary.getDerivedStateFromError(new Error('Unexpected render crash'));
  assert.equal(errorState.hasError, true);
  assert.equal(errorState.error?.message, 'Unexpected render crash');

  let resetCalled = false;
  let closedCalled = false;
  const boundary = new ErrorBoundary({
    title: 'Unable to display lead form',
    description: 'Please retry.',
    onReset: () => {
      resetCalled = true;
    },
    onClose: () => {
      closedCalled = true;
    },
    children: React.createElement('p', null, 'Child content'),
  });
  boundary.state = errorState;

  const fallbackHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
  assert.match(fallbackHtml, /role="alert"/);
  assert.match(fallbackHtml, /Unable to display lead form/);
  assert.match(fallbackHtml, /Try Again/);
  assert.match(fallbackHtml, /Close/);

  boundary.setState = (updater: unknown) => {
    const patch =
      typeof updater === 'function'
        ? (updater as (prev: typeof boundary.state) => typeof boundary.state)(boundary.state)
        : (updater as typeof boundary.state);
    boundary.state = { ...boundary.state, ...patch };
  };
  boundary.handleReset();
  assert.equal(resetCalled, true);
  assert.equal(boundary.state.hasError, false);
  assert.equal(boundary.state.error, null);
  assert.equal(closedCalled, false);
});

test('classifyFormError gives record-not-found guidance and masks unknown database codes', () => {
  const missingRecord = classifyFormError(
    {
      code: 'PGRST116',
      message: 'JSON object requested, multiple (or no) rows returned',
    },
    'invoice'
  );
  assert.equal(missingRecord.kind, 'reference');
  assert.equal(
    missingRecord.message,
    'This record could not be found. Please refresh and try again.'
  );

  const pgrstError = classifyFormError(
    { code: 'PGRST999', message: 'The record query returned an internal detail.' },
    'lead'
  );
  assert.equal(pgrstError.kind, 'unknown');
  assert.equal(pgrstError.message, 'Failed to save lead. Please try again.');

  const sqlStateError = classifyFormError(
    { code: '42P01', message: 'Internal table name leaked from the database.' },
    'lead',
    { action: 'load' }
  );
  assert.equal(sqlStateError.kind, 'unknown');
  assert.equal(sqlStateError.message, 'Failed to load leads. Please try again.');
});