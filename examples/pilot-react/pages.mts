// The Angular test host gives React the DOM driver of the pilot unchanged. Only the draft and insertion of a
// pre-filled item go through the two hooks of the driver. Inputs, moves and submissions go through the DOM.
import '@angular/compiler';
import { Component, ElementRef, inject } from '@angular/core';
import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { PackageIndex } from '../../scripts/lib/packages.ts';
import { bundleBuilt } from '../../bench/pilot/report.ts';
import { frenchSupplier, germanSupplier } from '../pilot/scenarios.ts';
import { typed } from '../../bench/pilot/page-tests.ts';
import { importPage, NotHeld, openPage, pageEngine, type PageModule } from '../../bench/pilot/pages.ts';
import { PILOT } from '../../packages/angular/pilot/pages/application.ts';
import type { Bundle } from '../../scripts/lib/bundle.ts';
import { complete, edit, interactions } from '../pilot/interactions.ts';
import { askingPause, pathPattern } from '../pilot/model.ts';
import { passTime, replay } from '../pilot/replay.ts';
import type { PilotOptions, PilotServer } from './application.ts';
import { answer, judge, possible } from './judge.ts';

const { createRoot } = await import('react-dom/client');
const { flushSync } = await import('react-dom');

export async function reactHost(bundle: Bundle): Promise<PageModule> {
  type Controller =
    ReturnType<typeof import('./tanstack-page.ts').create> | ReturnType<typeof import('./library-page.ts').create>;
  const { create, Page } = (await importPage(process.cwd(), bundle.code)) as unknown as {
    create(options: PilotOptions): Controller;
    Page: ComponentType<{ pilot: Controller; server: PilotServer }>;
  };
  class Host {
    readonly options = inject(PILOT) as PilotOptions;
    readonly controller = create(this.options);
    constructor() {
      // The DOM driver already knows how to read a form node and insert a pre-filled row into it.
      const pilot = this.controller;
      if ('form' in pilot) Object.assign(this, { form: pilot.form });
      else Object.assign(this, { pilot: { tree: () => ({ value: pilot.values }), insert: pilot.insert } });
    }
    readonly host = inject(ElementRef<HTMLElement>).nativeElement;
    readonly root = createRoot(this.host);
    ngAfterViewInit(): void {
      flushSync(() => this.root.render(createElement(Page, { pilot: this.controller, server: this.options.server })));
      // A move may press the next button before the event loop returns. jsdom has no inert property.
      this.host.addEventListener('click', (event: Event) => {
        if ((event.target as Element).textContent?.startsWith('Move ')) flushSync(() => {});
      });
      const form = this.host.querySelector('form')!;
      if (!('inert' in form))
        Object.defineProperty(form, 'inert', { get: () => this.host.querySelector('form')!.hasAttribute('inert') });
    }
    ngOnDestroy(): void {
      this.root.unmount();
      this.controller.close();
    }
  }
  Component({ selector: 'pilot-react-' + bundle.bundler, template: '' })(Host);
  return { Page: Host as unknown as PageModule['Page'], PILOT };
}

export async function play(module: PageModule, interaction: (typeof interactions)[number]): Promise<void> {
  const { open, close } = pageEngine(module);
  try {
    assert.deepEqual(await replay(interaction, open), [], interaction.name);
  } finally {
    close();
  }
}

export async function accept(module: PageModule, scenario: (typeof possible)[number]): Promise<boolean> {
  const values = complete(scenario.values);
  const agrees = { siren: async () => [] };
  let page = openPage(module, undefined, scenario.today, agrees);
  let typedIn = true;
  try {
    try {
      await typed(page, values);
    } catch (error) {
      if (!(error instanceof NotHeld)) throw error;
      page.destroy();
      page = openPage(module, values, scenario.today, agrees);
      typedIn = false;
    }
    await passTime(askingPause, [page]);
    if (page.submit() && scenario.server !== 'accepted') page.place!(answer(scenario));
    await page.settle();
    judge(
      scenario,
      page.look().shown.map(({ rule, path }) => ({ code: rule, path })),
      page.sent,
      true,
    );
    const summary = page.outputs();
    assert.equal(summary.length, 2);
    for (const { path, value, derivation } of scenario.derived) {
      const expected = String(value ?? '');
      switch (pathPattern(path)) {
        case 'catalogue.products[*].priceIncludingVat':
          assert.deepEqual(page.outputs(path.slice(0, -1)), [expected], derivation);
          break;
        case 'catalogue.summary.productCount':
          assert.equal(summary[0], expected, derivation);
          break;
        case 'catalogue.summary.highestDiscount':
          assert.equal(summary[1], expected, derivation);
          break;
      }
    }
    return typedIn;
  } finally {
    page.destroy();
  }
}

/** Text and controls, including choices that a scenario never picks and navigation the driver finds by position. */
export async function comparePages(react: PageModule): Promise<void> {
  const root = process.cwd();
  const [bundle] = await bundleBuilt(root, 'library-page', new PackageIndex());
  const angular = await importPage(root, bundle!.code);
  for (const draft of [undefined, complete(frenchSupplier), complete(germanSupplier)]) {
    const read = async (module: PageModule) => {
      const page = openPage(module, draft, interactions[0]!.today, { siren: async () => [] });
      try {
        await passTime(askingPause, [page]);
        page.look();
        const words: string[] = [];
        const visit = (node: Node): void => {
          if (node.nodeType === 3 && node.textContent?.trim()) words.push(node.textContent.trim());
          node.childNodes.forEach(visit);
        };
        visit(page.host);
        const controls = Array.from(page.host.querySelectorAll<HTMLInputElement>('input,select'), (input) => [
          input.type,
          input.required,
        ]);
        return { words, controls };
      } finally {
        page.destroy();
      }
    };
    assert.deepEqual(await read(react), await read(angular));
  }
}

export async function partialDate(module: PageModule): Promise<void> {
  const path = ['terms', 'validTo'];
  const driver = pageEngine(module);
  try {
    const page = driver.open(edit(complete(germanSupplier), path, ''), interactions[0]!.today, {
      siren: async () => [],
    });
    await page.settle();
    const input = page.field(path).querySelector('input')!;
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });
    assert.equal(page.sendFrom(path), false);
    await page.settle();
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    Reflect.deleteProperty(input, 'validity');
    page.leave(path);
    await page.settle();
    assert.equal(input.getAttribute('aria-invalid'), 'false');
    assert.equal(page.sendFrom(path), true);
  } finally {
    driver.close();
  }
}
