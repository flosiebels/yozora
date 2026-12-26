// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {beginDrag} from './drag.js';

// Raw pointer capture, keyboard selection and IME state live beside the
// focused control. Commands and the lifetime of every tab live in C++.
export function gestures(root, send) {
  let resize;
  let frame;
  let shift = 0;
  let lastWheel = 0;
  let blockedUntil = 0;
  let choice = -1;
  let input;
  let query = '';
  let lastResults = '';
  let completing = false;
  let completion = '';
  let composed;
  let waiting;
  let panelOpen = false;
  let hideGrid;
  let pressedAt = -Infinity;
  let held = false;
  // A press on an extension closes its previous native panel. Keep that
  // button under the pointer until the press is complete.
  function pressGrid(event) {
    clearTimeout(hideGrid);
    if (event.button !== 0) return;
    held = true;
    pressedAt = performance.now();
    const release = () => {
      held = false;
      pressedAt = performance.now();
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
  }
  function settle() {
    if (!input || input.value === query || !completing) return;
    query = input.value;
    completing = false;
    send('query', '', query);
  }
  function applyCompletion(typing = false) {
    if (!input || !completing || (!typing && lastResults !== query)) return;
    if (choice === 0 && completion.length > query.length &&
        completion.toLowerCase().startsWith(query.toLowerCase())) {
      input.value = query + completion.slice(query.length);
      input.setSelectionRange(query.length, input.value.length);
    } else if (input.value !== query) {
      input.value = query;
    }
  }
  function ask(text, inserted) {
    composed = null;
    query = text;
    completing = inserted && input.value === query && input.selectionStart === query.length;
    select(query.trim() ? 0 : -1);
    if (completing && completion.toLowerCase().startsWith(query.toLowerCase())) {
      // Keep the untyped suffix selected while the browser answers this key.
      applyCompletion(true);
    }
    send('query', '', query, completing);
  }
  function askComposed(inserted = composed?.inserted) {
    if (composed) ask(composed.text, inserted);
  }
  let linger;
  let slide;
  let zone;
  let pinned;
  let returnFocus;
  let notice;
  let noticed = false;
  let list;
  let front;
  const room = new ResizeObserver(
      () => front.scrollIntoView({block: 'nearest', inline: 'nearest'}));
  const rows = () => [...root.querySelectorAll('.command-bar-row')];
  const active = () => rows()[choice];
  const alternate = e => e.metaKey || e.ctrlKey;
  function select(index) {
    choice = index;
    rows().forEach((row, i) => {
      row.toggleAttribute('data-selected', index === i);
      row.setAttribute('aria-selected', String(index === i));
    });
    const row = active();
    if (row) {
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({block: 'nearest'});
    } else {
      input?.removeAttribute('aria-activedescendant');
    }
  }

  function stay() {
    clearTimeout(linger);
    clearTimeout(slide);
    zone?.querySelector('.floating-sidebar')?.removeAttribute('data-leaving');
  }
  function leave() {
    stay();
    if (!zone || pinned || resize || document.documentElement.hasAttribute('data-dragging') ||
        root.querySelector('.inline-edit,.extension-menu,[data-extension][data-open]')) return;
    linger = setTimeout(() => {
      zone?.querySelector('.floating-sidebar')?.setAttribute('data-leaving', '');
    }, 150);
    slide = setTimeout(() => send('hide-floating'), 300);
  }
  // The window's own buttons lie on the floating sidebar, but the system draws
  // them. The browser moves them along: from where to where, for how long, how
  // long since, and whether with --yz-spring or `ease` (see overlay.css).
  function slideControls(e) {
    const panel = e.target;
    if (!panel.matches('.floating-sidebar')) return;
    const arriving = e.type === 'animationstart';
    if (!arriving && e.propertyName !== 'translate') return;
    const motion = panel.getAnimations().find(a => arriving ?
      a.animationName === e.animationName : a.transitionProperty === 'translate');
    if (!motion) return;
    const {duration, progress} = motion.effect.getComputedTiming();
    const far = panel.offsetWidth + 12;
    const away = panel.hasAttribute('data-right') ? far : -far;
    const y = panel.hasAttribute('data-leaving') ? away : 0;
    let x = away;
    if (!arriving) {
      // It has moved a little by now, and may have turned round halfway.
      const at = panel.getBoundingClientRect().left - panel.offsetLeft -
        panel.offsetParent.getBoundingClientRect().left;
      x = progress < 1 ? (at - y * progress) / (1 - progress) : y;
    }
    const width = motion.startTime === null ? 0 : performance.now() - motion.startTime;
    send('slide', '', String(Math.round(duration)), arriving, {x, y, width});
  }
  root.addEventListener('animationstart', slideControls);
  root.addEventListener('transitionstart', slideControls);
  // The Library notice stays open while it is hovered or focused.
  function hold(on) {
    if (on === noticed) return;
    noticed = on;
    send('library-hold', '', String(on));
  }
  const point = () => hold(!!notice?.matches(':hover,:focus-within'));
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) {
    root.addEventListener(type, () => {
      if (notice) queueMicrotask(point);
    });
  }
  window.addEventListener('blur', () => {
    if (!panelOpen && root.querySelector('.extension-menu')) send('hide-extensions');
  });
  root.addEventListener('pointerover', e => {
    if (e.target.closest('.shell-edge')) send('float');
  });
  root.addEventListener('pointerdown', e => {
    if (e.target.closest('.extensions')) pressGrid(e);
    if (e.button !== 0) return;
    const target = e.target;
    if (target === input) {
      askComposed(false);
      settle();
    }
    const picker = target.closest('.capture-picker');
    if (picker) {
      pick(picker, e, send);
      return;
    }
    if (root.querySelector('.extension-menu') && !target.closest('.extensions')) {
      send('hide-extensions');
    }
    const action = target.dataset.action;
    if (action === 'dismiss' || action === 'peek-close' && target.matches('.scrim')) {
      send(action);
      return;
    }
    const node = target.closest('[data-node-id]');
    if (node && !target.closest('button,input')) {
      if (node.dataset.action === 'activate') send('activate', node.dataset.nodeId);
      beginDrag(e, node.dataset.nodeId, send);
      return;
    }
    if (action === 'resize' || action === 'resize-split') {
      target.setPointerCapture(e.pointerId);
      const floating = target.closest('.floating-sidebar-zone');
      if (floating) {
        target.setAttribute('data-resizing', '');
        stay();
      }
      // The sidebar follows the pointer itself. The split divider moves
      // relative to the original press anywhere within its eight-pixel gap.
      const offset = action === 'resize-split' ?
        e.clientX - target.offsetLeft - target.offsetWidth / 2 :
        floating ? floating.getBoundingClientRect().left +
          floating.querySelector('.floating-sidebar').offsetLeft : 0;
      // On the right, the width counts from the window's far edge. The overlay
      // grows with the sidebar there, so only the screen stays put.
      let edge;
      if (target.hasAttribute('data-right')) {
        const panel = floating?.querySelector('.floating-sidebar').getBoundingClientRect();
        edge = e.screenX - e.clientX + (panel?.right ?? window.innerWidth);
      }
      resize = {target, action, id: e.pointerId, offset, edge};
    }
  });
  const drag = e => {
    if (!resize || e.pointerId !== resize.id) return;
    const {action, offset, edge} = resize;
    const value = edge === undefined ? e.clientX - offset : edge - e.screenX;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => send(action, '', String(Math.round(value))));
  };
  root.addEventListener('pointermove', drag);
  function release(e) {
    if (!resize || e.pointerId !== resize.id) return;
    resize.target.removeAttribute('data-resizing');
    resize = null;
    if (zone) {
      const area = zone.getBoundingClientRect();
      if (e.clientX < area.left || e.clientX > area.right ||
          e.clientY < 0 || e.clientY > window.innerHeight) leave();
    }
  }
  root.addEventListener('pointercancel', release);
  root.addEventListener('pointerup', e => {
    release(e);
    if (!e.target.closest('.sidebar,.tab-strip,.bars,.bar-panel,.library-news') ||
        e.target.closest('.extension-button,.extensions,.inline-edit,.update-card')) return;
    clearTimeout(returnFocus);
    returnFocus = setTimeout(() => {
      if (!(document.activeElement instanceof HTMLInputElement)) send('focus-page');
    });
  });
  root.addEventListener('wheel', e => {
    const strip = e.target.closest('.tab-strip-tabs,.bar-list');
    if (strip && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      strip.scrollLeft += e.deltaY;
      return;
    }
    if (!e.target.closest('.sidebar') || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return;
    const now = performance.now();
    if (now < blockedUntil) {
      blockedUntil = now + 220;
      return;
    }
    if (now - lastWheel > 200) shift = 0;
    lastWheel = now;
    shift += e.deltaX;
    if (Math.abs(shift) < 70) return;
    send(shift > 0 ? 'space-next' : 'space-previous');
    shift = 0;
    blockedUntil = now + 450;
  }, {passive: true});

  function invoke(el, e) {
    if (!el || el.disabled || el.matches('input')) return;
    const {action, target} = el.dataset;
    if (!action || ['resize', 'resize-split'].includes(action)) return;
    if (action === 'activate' && el.dataset.nodeId && e.detail !== 0) {
      // The press has already selected the tab, so close the panel it was in.
      if (el.closest('.bar-panel')) send('close-panel');
      return;
    }
    if (el.matches('.scrim,[class$="-backdrop"],.little-field-bar')) return;
    let rect;
    // The window can lose focus before the toolbar notifies us that its popup
    // opened. Keep the menu under the pressed extension.
    if (action === 'extension') panelOpen = true;
    if (['extension', 'extensions', 'spaces', 'folder', 'site', 'popups'].includes(action)) {
      const r = el.getBoundingClientRect();
      const stage = el.closest('.overlay-stage')?.getBoundingClientRect();
      rect = {x: r.x - (stage?.x || 0), y: r.y - (stage?.y || 0), width: r.width, height: r.height};
    }
    if (action === 'accept') composed = null;
    send(action, target, action === 'accept' ? query : '', alternate(e), rect);
    if (action === 'activate' && el.closest('.bar-panel')) send('close-panel');
  }

  root.addEventListener('click', e => invoke(e.target.closest('[data-action]'), e));
  root.addEventListener('dblclick', e => {
    const el = e.target.closest('[data-double]');
    if (el) send(el.dataset.double, el.dataset.target);
  });
  root.addEventListener('auxclick', e => {
    const el = e.target.closest('[data-node-id]');
    if (el && e.button === 1 && el.dataset.action === 'activate') send('close', el.dataset.nodeId);
  });
  root.addEventListener('contextmenu', e => {
    const el = e.target.closest('[data-context]');
    e.preventDefault();
    if (!el) return;
    // The tab layout menu opens on empty space only, not on controls.
    if (el.dataset.context === 'layout-menu' && e.target.closest(
        'button,input,.address-field,.update-card,.media-bar,.library-news')) return;
    send(el.dataset.context, el.dataset.target);
  });

  function rename(el, cancel = false) {
    if (el.dataset.done) return;
    el.dataset.done = 'true';
    send('rename', el.dataset.target, cancel ? '' : el.value, cancel);
  }
  root.addEventListener('focusout', e => {
    if (e.target.matches('.inline-edit') && e.target.isConnected) rename(e.target);
  });
  root.addEventListener('input', e => {
    const el = e.target;
    if (e.isComposing) return;
    if (el.dataset.action === 'omnibox') {
      query = el.value;
      // While focus is moving into the overlay Blink can still report
      // the old, empty selection. Only correct a complete insertion.
      // Editing in the middle or deleting a suffix must keep its caret.
      if (e.inputType === 'insertText' && e.data === query && query &&
          el.selectionStart === 0 && el.selectionEnd === 0) {
        el.setSelectionRange(query.length, query.length);
      }
      if (el.closest('.little-field')) return;
      ask(query, !e.inputType?.startsWith('delete'));
    }
    if (el.dataset.action === 'find') send('find', '', el.value);
    if (el.dataset.action === 'ask-quit') send('ask-quit', '', String(el.checked));
  });
  // An answer to the text before must not replace what is being composed.
  root.addEventListener('compositionstart', () => completing = false);
  // The last input event of a composition still counts as composing. One that
  // is ended by a press or by losing the keyboard has none.
  root.addEventListener('compositionend', e => {
    const el = e.target;
    if (el.dataset.action === 'find') send('find', '', el.value);
    if (el !== input || el.closest('.little-field')) return;
    composed = {text: el.value, inserted: e.data !== ''};
    // On a Mac a press ends the composition before the page hears of the
    // press itself. A result has to stay under the pointer until it is let go.
    clearInterval(waiting);
    waiting = setInterval(() => {
      if (root.querySelector('.command-bar-row:active')) return;
      clearInterval(waiting);
      askComposed();
    }, 50);
  });
  window.addEventListener('keydown', e => {
    if (e.isComposing || e.defaultPrevented) return;
    askComposed();
    const el = e.target;
    const key = e.key;
    if (el.matches?.('.inline-edit')) {
      if (key === 'Enter' || key === 'Escape') {
        e.preventDefault();
        rename(el, key === 'Escape');
        // A keyboard edit borrows focus from the page. A pointer blur
        // already has a destination and must leave focus there.
        send('focus-page');
      }
      e.stopPropagation();
      return;
    }
    if (key === 'Enter' && root.querySelector('.capture-picker')) {
      e.preventDefault();
      send('capture', '', 'all');
      return;
    }
    if (key === 'Escape') {
      e.preventDefault();
      if (root.querySelector('.extension-menu')) {
        send('hide-extensions');
        send('focus-page');
        return;
      }
      send('escape');
    } else if (el === input) {
      if (key === 'Enter') {
        e.preventDefault();
        send('accept', lastResults === query ? active()?.dataset.target : '', el.value, alternate(e));
      } else if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        const count = rows().length;
        if (!count) return;
        const delta = key === 'ArrowDown' ? 1 : -1;
        select(choice < 0 ? (delta > 0 ? 0 : count - 1) : (choice + delta + count) % count);
        applyCompletion();
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) {
        settle();
      }
    } else if (el.matches?.('[data-action=find]') && key === 'Enter') {
      e.preventDefault();
      send(e.shiftKey ? 'previous' : 'next');
    } else if (key === 'Enter' && root.querySelector('.quit-dialog') && !el.matches?.('button')) {
      e.preventDefault();
      send('quit');
    } else if (el.matches?.('[role=tab],[role=button]') && !el.matches('button') &&
               (key === 'Enter' || key === ' ')) {
      e.preventDefault();
      el.click();
    } else if (el.closest?.('.extensions') && key.startsWith('Arrow')) {
      const options = [...root.querySelectorAll('.extension-menu-open')];
      if (!options.length) return;
      const columns = options.filter(b => b.parentNode.offsetTop === options[0].parentNode.offsetTop).length;
      const delta = {ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1}[key];
      const at = options.indexOf(el);
      options[at < 0 ? 0 : at + delta]?.focus();
      e.preventDefault();
    } else if (list && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      e.preventDefault();
      const options = [...list.querySelectorAll('button.bar-panel-row,[data-node-id]')];
      const at = options.indexOf(document.activeElement);
      const last = options.length - 1;
      const to = key === 'Home' || key === 'ArrowDown' && at === last ? 0 :
        key === 'End' || key === 'ArrowUp' && at <= 0 ? last :
        at + (key === 'ArrowDown' ? 1 : -1);
      options[to]?.focus();
    }
  });
  return data => {
    const field = root.querySelector('[data-action=omnibox]');
    if (input !== field) {
      composed = null;
      input = field;
      query = field?.value || '';
      choice = query ? 0 : -1;
      completing = false;
    }
    if (input) {
      lastResults = data.query;
      select(choice);
      completion = data.completion || '';
      // Typing leaves the caret after the text, any completion selected behind
      // it. Once the user has moved it, it stays, and the field as it is, too.
      const typing = input.selectionStart === query.length && input.selectionEnd === input.value.length;
      if (typing) applyCompletion();
      else settle();
    }
    const panel = root.querySelector('.floating-sidebar-zone');
    const wasPinned = pinned;
    pinned = data.pinned;
    if (zone !== panel) {
      stay();
      zone = panel;
      zone?.addEventListener('pointerenter', stay);
      zone?.addEventListener('pointerleave', leave);
    }
    const hadPanel = panelOpen;
    panelOpen = !!root.querySelector('[data-extension][data-open]');
    const grid = root.querySelector('.extensions');
    if (panelOpen || !grid?.querySelector('.extension-menu')) clearTimeout(hideGrid);
    if (hadPanel && !panelOpen && data.panelClosedByWindow &&
        grid?.querySelector('.extension-menu') && !held && performance.now() - pressedAt >= 400) {
      clearTimeout(hideGrid);
      hideGrid = setTimeout(() => send('hide-extensions'), grid.matches(':hover') ? 350 : 90);
    }
    // Release the hold once the notice has been removed or is being dismissed.
    const told = root.querySelector('.library-news:not([data-leaving])');
    if (notice !== told) {
      hold(false);
      notice = told;
    }
    if (zone && (pinned || panelOpen)) stay();
    if (zone && (wasPinned || hadPanel) && !pinned && !panelOpen && !zone.matches(':hover')) leave();
    // Focus a panel when it opens, so that the arrow keys move through its items.
    const opened = root.querySelector('.bar-panel');
    if (list !== opened) {
      list = opened;
      if (!list?.contains(document.activeElement)) {
        (list?.querySelector('.extension-menu') ?? list)?.focus();
      }
    }
    // Scroll the selected tab into view when the selection, its width or the width
    // of its row changes. Otherwise keep the scroll position.
    const tab = root.querySelector(
        ':is(.tab-strip-tab,.bar-tile)[data-selected]:not([data-leaving])');
    if (tab !== front) {
      front = tab;
      room.disconnect();
      if (tab) {
        room.observe(tab);
        room.observe(tab.closest('.tab-strip-tabs, .bar-list'));
      }
    }
  };
}

function pick(picker, start, send) {
  const box = picker.getBoundingClientRect();
  const x = e => Math.min(box.width, Math.max(0, e.clientX - box.left));
  const y = e => Math.min(box.height, Math.max(0, e.clientY - box.top));
  const chosen = document.createElement('div');
  chosen.className = 'capture-picker-chosen';
  const hint = picker.querySelector('p');
  if (hint) hint.hidden = true;
  picker.append(chosen);
  picker.setPointerCapture(start.pointerId);
  const move = e => {
    const rect = {
      x: Math.min(x(start), x(e)), y: Math.min(y(start), y(e)),
      width: Math.abs(x(start) - x(e)), height: Math.abs(y(start) - y(e)),
    };
    Object.assign(chosen.style, {left: rect.x + 'px', top: rect.y + 'px',
      width: rect.width + 'px', height: rect.height + 'px'});
    return rect;
  };
  move(start);
  const finish = e => {
    picker.removeEventListener('pointermove', move);
    picker.removeEventListener('pointerup', finish);
    picker.removeEventListener('pointercancel', finish);
    if (e.type === 'pointercancel') send('escape');
    else send('capture', '', '', false, move(e));
  };
  picker.addEventListener('pointermove', move);
  picker.addEventListener('pointerup', finish);
  picker.addEventListener('pointercancel', finish);
}
