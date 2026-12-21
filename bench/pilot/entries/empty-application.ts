// An application of one page that shows nothing, with all it runs on: what the applications beside it weigh over it is
// what their page brings.
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

@Component({ selector: 'pilot-page', template: '' })
export class EmptyPage {}

/** Starts the application on the page. */
export const start = () => bootstrapApplication(EmptyPage);
