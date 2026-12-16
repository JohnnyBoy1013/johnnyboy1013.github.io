const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function preview() {
  const handlers = {};
  const classes = new Set();
  const attributes = {};
  let draws = 0;
  const video = {
    paused: true,
    currentTime: 0,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  };
  const canvas = {
    width: 960,
    height: 540,
    getContext() { return { drawImage() { draws++; } }; },
  };
  const media = {
    querySelector(selector) { return selector === 'video' ? video : canvas; },
    addEventListener(name, handler) { handlers[name] = handler; },
    classList: { add(name) { classes.add(name); }, remove(name) { classes.delete(name); } },
    setAttribute(name, value) { attributes[name] = value; },
  };
  return { media, video, handlers, classes, attributes,
    get draws() { return draws; } };
}

function setup({ readyState = 'loading', idle = true, reduced = false } = {}) {
  const previews = [preview(), preview()];
  const handlers = {};
  const cancelled = [];
  let nextFrame = 0;
  const year = { textContent: '' };
  const widget = {
    dataset: { src: 'https://statable.com/widget.js', id: '3384626' },
    replacements: 0,
    replaceWith(script) { this.replacement = script; this.replacements++; },
  };
  const visitorDetails = {
    open: false,
    addEventListener(name, handler) { handlers[`visitor-${name}`] = handler; },
    querySelector() { return widget.replacement ? null : widget; },
  };
  const document = {
    readyState,
    querySelectorAll(selector) {
      assert.equal(selector, '.paper-media');
      return previews.map(item => item.media);
    },
    querySelector(selector) { return selector === '#year' ? year : visitorDetails; },
    createElement() { return { dataset: {} }; },
  };
  const window = {
    addEventListener(name, handler) { handlers[name] = handler; },
    setTimeout(handler, delay) { handlers.timer = handler; handlers.delay = delay; },
  };
  if (idle) window.requestIdleCallback = (handler, options) => {
    handlers.idle = handler;
    handlers.timeout = options.timeout;
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/script.js', 'utf8'), {
    document,
    window,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: () => ++nextFrame,
    cancelAnimationFrame: id => cancelled.push(id),
    Date,
  });
  return { previews, handlers, year, widget, visitorDetails, cancelled };
}

test('hover plays the muted preview and leaving restores the poster', async () => {
  const page = setup();
  const { handlers, year, widget, visitorDetails } = page;
  const { classes, attributes, video, handlers: controls } = page.previews[0];
  controls.pointerenter({ pointerType: 'mouse' });
  await Promise.resolve();
  assert.equal(video.paused, false);
  assert.equal(attributes['aria-pressed'], 'true');
  assert.equal(classes.has('is-playing'), true);
  assert.equal(page.previews[0].draws, 1);

  video.currentTime = 3;
  controls.pointerleave({ pointerType: 'mouse' });
  assert.equal(video.paused, true);
  assert.equal(video.currentTime, 0);
  assert.equal(attributes['aria-pressed'], 'false');
  assert.equal(classes.has('is-playing'), false);
  assert.deepEqual(page.cancelled, [1]);
  assert.equal(year.textContent, new Date().getFullYear());

  handlers['visitor-toggle']();
  assert.equal(widget.replacement, undefined);
  visitorDetails.open = true;
  handlers['visitor-toggle']();
  assert.equal(widget.replacement.src, 'https://statable.com/widget.js');
  assert.deepEqual(Object.assign({}, widget.replacement.dataset), { id: '3384626' });
  handlers.load();
  handlers.idle();
  assert.equal(widget.replacements, 1);
});

test('map preloads only after page load and an idle callback, while staying folded', () => {
  const { handlers, widget, visitorDetails } = setup();
  assert.equal(widget.replacement, undefined);
  assert.equal(handlers.idle, undefined);
  handlers.load();
  assert.equal(widget.replacement, undefined);
  assert.equal(handlers.timeout, 3000);
  handlers.idle();
  assert.equal(widget.replacement.src, widget.dataset.src);
  assert.equal(visitorDetails.open, false);
  visitorDetails.open = true;
  handlers['visitor-toggle']();
  assert.equal(widget.replacements, 1);
});

test('already loaded pages schedule preloading with a timer when idle callbacks are unsupported', () => {
  const { handlers, widget, visitorDetails } = setup({ readyState: 'complete', idle: false });
  assert.equal(handlers.load, undefined);
  assert.equal(handlers.delay, 1000);
  assert.equal(widget.replacement, undefined);
  handlers.timer();
  assert.equal(widget.replacements, 1);
  assert.equal(visitorDetails.open, false);
});

test('each project controls its own preview, including keyboard and reduced motion', async () => {
  const { previews: [first, second] } = setup({ reduced: true });
  first.handlers.pointerenter({ pointerType: 'mouse' });
  assert.equal(first.video.paused, true);
  second.handlers.keydown({ key: 'Enter', preventDefault() {} });
  await Promise.resolve();
  assert.equal(first.draws, 0);
  assert.equal(second.draws, 1);
  assert.equal(second.attributes['aria-pressed'], 'true');
  first.handlers.click();
  await Promise.resolve();
  second.handlers.blur();
  assert.equal(second.video.paused, true);
  assert.equal(first.video.paused, false);
  assert.equal(first.attributes['aria-pressed'], 'true');
  first.handlers.click();
  assert.equal(first.video.paused, true);
});
