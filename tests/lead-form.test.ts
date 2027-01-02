import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';
import { type Lead } from '../src/lib/types';

interface LeadFormHarness {
  container: HTMLElement;
  dom: JSDOM;
  attempts: Partial<Lead>[];
  rejectFirst: (error: Error) => void;
  getCloseCalls: () => number;
  cleanup: () => Promise<void>;
}

async function createLeadFormHarness(initialData?: Lead): Promise<LeadFormHarness> {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/',
  });
  const globalNames = [
    'window',
    'document',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLSelectElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'IS_REACT_ACT_ENVIRONMENT',
  ];
  const originalGlobals = new Map(
    globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const domGlobals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLSelectElement: dom.window.HTMLSelectElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(domGlobals)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }

  const [{ createRoot }, { default: LeadForm }, { ToastProvider }] = await Promise.all([
    import('react-dom/client'),
    import('../src/components/forms/LeadForm'),
    import('../src/contexts/ToastContext'),
  ]);
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  const attempts: Partial<Lead>[] = [];
  let rejectFirst!: (error: Error) => void;
  const firstAttempt = new Promise<void>((_resolve, reject) => {
    rejectFirst = reject;
  });
  let closeCalls = 0;

  function LeadFormHarness() {
    const [isOpen, setIsOpen] = useState(true);
    const close = () => {
      closeCalls += 1;
      setIsOpen(false);
    };

    return React.createElement(
      ToastProvider,
      null,
      isOpen
        ? React.createElement(LeadForm, {
            initialData,
            onClose: close,
            onSubmit: async (lead: Partial<Lead>) => {
              attempts.push(lead);
              if (attempts.length === 1) await firstAttempt;
              close();
            },
          })
        : React.createElement('p', null, 'Form closed')
    );
  }

  await act(async () => {
    root.render(React.createElement(LeadFormHarness));
  });

  return {
    container,
    dom,
    attempts,
    rejectFirst: (error) => rejectFirst(error),
    getCloseCalls: () => closeCalls,
    cleanup: async () => {
      await act(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 3100));
      });
      await act(async () => {
        root.unmount();
      });
      container.remove();
      dom.window.close();
      for (const [name, descriptor] of originalGlobals) {
        if (descriptor) {
          Object.defineProperty(globalThis, name, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, name);
        }
      }
    },
  };
}

async function changeInput(dom: JSDOM, container: HTMLElement, id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`);
  assert.ok(input, `Expected input #${id} to exist`);
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')?.set;
  assert.ok(setter, 'Expected JSDOM input value setter to exist');

  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}

async function submitForm(dom: JSDOM, container: HTMLElement) {
  const form = container.querySelector('form');
  assert.ok(form, 'Expected lead form to remain mounted');

  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
}

async function verifyLeadSubmissionFlow(initialData?: Lead) {
  const harness = await createLeadFormHarness(initialData);
  try {
    const name = initialData ? 'Updated Lead' : 'New Lead';
    const phone = '9876543210';
    if (!initialData) {
      await changeInput(harness.dom, harness.container, 'lead-name', name);
      await changeInput(harness.dom, harness.container, 'lead-phone', phone);
    } else {
      await changeInput(harness.dom, harness.container, 'lead-name', name);
    }

    await submitForm(harness.dom, harness.container);
    const submitButton = harness.container.querySelector<HTMLButtonElement>('button[type="submit"]');
    assert.ok(submitButton);
    assert.equal(submitButton.disabled, true);
    assert.match(submitButton.textContent ?? '', initialData ? /Updating/ : /Adding/);
    assert.equal(harness.attempts.length, 1);

    await act(async () => {
      harness.rejectFirst(new Error('Could not save lead'));
      await Promise.resolve();
      await Promise.resolve();
    });

    const form = harness.container.querySelector('form');
    assert.ok(form, 'The form stays open after a failed submission');
    assert.equal(harness.getCloseCalls(), 0);
    assert.equal(harness.container.querySelector<HTMLInputElement>('#lead-name')?.value, name);
    if (!initialData) {
      assert.equal(harness.container.querySelector<HTMLInputElement>('#lead-phone')?.value, phone);
    }
    assert.match(form.querySelector('[role="alert"]')?.textContent ?? '', /Could not save lead/);
    assert.match(harness.container.querySelector('.fixed')?.textContent ?? '', /Could not save lead/);
    assert.equal(submitButton.disabled, false);

    const retryName = `${name} corrected`;
    await changeInput(harness.dom, harness.container, 'lead-name', retryName);
    assert.equal(form.querySelector('[role="alert"]'), null, 'Editing a field clears the stale submission alert');

    await submitForm(harness.dom, harness.container);
    assert.equal(harness.attempts.length, 2);
    assert.equal(harness.attempts[1].name, retryName);
    if (initialData) {
      assert.equal(harness.attempts[1].id, initialData.id);
    } else {
      assert.equal(harness.attempts[1].id, undefined);
      assert.equal(harness.attempts[1].phone, '+91 98765 43210');
    }
    assert.equal(harness.getCloseCalls(), 1);
    assert.equal(harness.container.querySelector('form'), null, 'The parent closes the form after a successful retry');
  } finally {
    await harness.cleanup();
  }
}

const existingLead: Lead = {
  id: 'lead-edit-1',
  name: 'Existing Lead',
  phone: '+91 98765 43210',
  email: 'existing@example.com',
  status: 'contacted',
  source: 'manual',
  score: 50,
  notes: '',
  activities: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test('LeadForm keeps create input after a rejection and closes after a successful retry', async () => {
  await verifyLeadSubmissionFlow();
});

test('LeadForm keeps edit input and id after a rejection and closes after a successful retry', async () => {
  await verifyLeadSubmissionFlow(existingLead);
});