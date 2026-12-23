// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {YozoraSectionElement} from './section.js';

export function getHtml(this: YozoraSectionElement) {
  return html`<!--_html_template_start_-->
${this.content()}
${this.getMessage() && !this.showsMessage() ? html`
  <div class="error" id="error" role="alert">${this.getMessage()}</div>
` : ''}
<!--_html_template_end_-->`;
}
