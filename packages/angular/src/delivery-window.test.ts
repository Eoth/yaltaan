import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEnvironmentInjector, EnvironmentInjector, RendererFactory2, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';

import { deliveryWindow } from '../../../examples/recipes/delivery-window.ts';

test('a late start puts the message on the end time until the dispatcher corrects it', () => {
  TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  TestBed.configureTestingModule({ providers: [{ provide: RendererFactory2, useValue: null }] });
  const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
  try {
    const slot = form(signal({ start: '14:00', end: '13:00' }), deliveryWindow, { injector });
    assert.equal(slot.start().valid(), true);
    assert.deepEqual(
      slot
        .end()
        .errors()
        .map((error) => error.message),
      ['Choose a later end time.'],
    );
    slot.end().value.set('15:00');
    assert.equal(slot().valid(), true);
  } finally {
    injector.destroy();
  }
});
