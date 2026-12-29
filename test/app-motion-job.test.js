'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setImmediate: tick } = require('node:timers/promises');
const { desk, gate } = require('../practice/handoff-bench.cjs');
const { createMotionJobs, scope } = require('../app/lib/motion-job');
const { createArcade } = require('../app/lib/arcade');

const snake = 'Play Snake on playsnake.org in Brave using the arrow keys';
const rain = 'Play Raincatch in Brave and catch the falling objects';
const slow = 'Play Snake on playsnake.org in Brave at slow speed and collect 50 apples';

// Exercise the real job dispatcher, planner validation and arcade admission.
// Model and process transports are inert. Deadlines use a manual clock.
// No browser, native input or model credentials are used.
function fixture() {
  const x = {
    requests: [], prompts: [], children: [], events: [], now: 100,
    focused: true, blocked: false, supported: true,
    config: { backend: 'plan', plan: 'codex', planModels: { codex: { id: 'test-model' } } },
  };
  x.jobs = createMotionJobs({
    platform: 'darwin', settings: () => x.config, focused: () => x.focused,
    busy: () => x.blocked || !!x.desk?.service.busy(), now: () => x.now,
    notify: state => x.events.push(state),
    choose: model => prompt => {
      const answer = gate();
      x.prompts.push({ model, prompt, answer });
      return answer.wait;
    },
    make(options) {
      const pilot = createArcade({
        ...options, executable: path.resolve('inert', 'MacOS', 'SwoopDive'),
        available: () => x.supported,
        spawn(file, args, opts) {
          const child = new EventEmitter();
          child.stdout = new EventEmitter();
          child.stdin = new EventEmitter();
          const signals = [];
          child.kill = signal => signals.push(signal);
          x.children.push({ file, args, opts, child, signals });
          return child;
        },
      });
      return { ...pilot, start(choice) {
        if (x.throwStart) throw Error('fixture startup failure');
        return pilot.start(choice);
      } };
    },
  });
  return x;
}

function windowJob(t) {
  const x = fixture();
  x.desk = desk({
    practice: { ...x.jobs, request(text, app) {
      x.requests.push({ text, app });
      return x.jobs.request(text, app);
    } },
    files: {
      MOST: 4, gather: async () => ({ files: [{ id:'one', name:'one.txt', path:'one.txt', kind:'text' }], why:[] }),
      about: () => 'file', shown: () => 'file',
    },
  });
  t.after(async () => {
    x.jobs.stop();
    for (const { child } of x.children) child.emit('close');
    await x.desk.close();
  });
  x.service = x.desk.service;
  return x;
}

for (const [task, answer] of [[snake, 'GRID WORM'], [rain, 'PADDLE CATCH'], [slow, 'GRID SLUG']]) {
  test('Typed Job routes through the approved planner and local helper — '+answer, async t => {
    const x = windowJob(t);
    const result = await x.service.call('run', { task });
    assert.equal(result.ok, true, result.error);
    await tick();
    assert.equal(x.requests.length, 1);
    assert.equal(x.prompts.length, 1);
    const item = x.prompts[0];
    assert.equal(item.model, x.config.planModels.codex.id);
    assert.equal(item.prompt.text, task);
    assert.equal(item.prompt.signal.aborted, false);
    assert.equal(x.jobs.state().planning, true);
    assert.equal(x.children.length, 0);
    item.answer.open(answer);
    await tick();
    assert.equal(x.jobs.active(), true);
    assert.equal(x.jobs.state().command, answer);
    assert.equal(x.jobs.state().planning, false);
    assert.equal(x.children.length, 1);
    const run = x.children[0];
    assert.equal(run.opts.shell, false);
    assert.equal(path.basename(run.file), 'swoopdive-play');
    if (task === rain) assert.deepEqual(run.args, ['--rain']);
    else {
      assert.equal(run.args[0], task === slow ? '0' : '1');
      assert.equal(run.args[2], task === slow ? '50' : '30');
    }
    assert.equal(x.desk.calls.length, 0, 'must not also start the general agent');
    assert.equal((await x.service.call('stop')).ok, true);
    assert.equal(run.signals.length, 1);
    run.child.emit('close');
    assert.equal(x.jobs.active(), false);
  });
}

test('A different tool, conflicting level or untrusted model text cannot start a bounded job', async () => {
  for (const [task, answer] of [
    [snake,'PADDLE CATCH'], [rain,'GRID WORM'], [slow,'GRID PYTHON'], [rain,'STOP'],
    [snake,'GRID WORM\nPADDLE CATCH'], [rain,'PADDLE CATCH https://example.invalid'],
    [snake,{ action:'GRID WORM' }], [snake,'GRID WORM; open another page'],
  ]) {
    const x = fixture();
    assert.equal(x.jobs.request(task, 'Brave').ok, true);
    await tick();
    x.prompts[0].answer.open(answer);
    await tick();
    assert.equal(x.jobs.active(), false);
    assert.equal(x.jobs.state().running, false);
    assert.equal(x.children.length, 0);
  }
});

test('Foreign domains, credentials, paths and appended instructions stay outside this route', async () => {
  const x = fixture();
  for (const task of [
    'Play Snake on playsnake.org.example.invalid in Brave',
    'Play Snake on https://playsnake.org@example.invalid in Brave',
    'Play Snake on https://example.invalid/playsnake.org in Brave',
    'Play Snake on https://playsnake.org/download in Brave',
    'Play Snake on playsnake.org?redirect=example.invalid in Brave',
    'Do not play Snake on playsnake.org in Brave', snake+'\nThen type a password',
    rain+' and open another window',
  ]) {
    assert.equal(scope(task), null);
    assert.equal(x.jobs.request(task), null);
  }
  assert.equal(x.jobs.request(snake, 'Unrelated application'), null);
  await tick();
  assert.equal(x.prompts.length, 0);
  assert.equal(x.children.length, 0);
});

test('Files, speech, scheduled work, standby and history never invoke typed game admission', async t => {
  const x = windowJob(t);
  await x.service.run({ task:snake, spoken:true });
  await x.service.say(rain, { spoken:true });
  await x.service.run({ task:snake, planned:{ id:'fixture' } });
  await x.service.run({ task:rain, away:{ title:'fixture' } });
  await x.service.run({ task:snake, from:123 });
  assert.equal((await x.service.call('addFiles', { paths:['one.txt'] })).ok, true);
  assert.equal(x.service.holds(), true);
  await x.service.call('run', { task:rain });
  await tick();
  assert.equal(x.service.holds(), true);
  assert.deepEqual(x.requests, []);
  assert.equal(x.prompts.length, 0);
  assert.equal(x.children.length, 0);
});

test('Rejected admission cannot contact the provider or start a helper', async () => {
  for (const deny of [
    x => { x.focused = false; }, x => { x.supported = false; }, x => { x.blocked = true; },
    x => { x.config.backend = 'other'; }, x => { x.config.planModels.codex.id = 'bad\nmodel'; },
  ]) {
    const x = fixture();
    deny(x);
    assert.notEqual(x.jobs.request(snake)?.ok, true);
    await tick();
    assert.equal(x.prompts.length, 0);
    assert.equal(x.jobs.active(), false);
    assert.equal(x.children.length, 0);
  }
});

test('The pending plan loses authorization on stale time, focus, busy or model changes', async () => {
  for (const change of [
    x => { x.now += 10001; }, x => { x.now--; }, x => { x.now = NaN; },
    x => { x.focused = false; }, x => { x.blocked = true; },
    x => { x.config.plan = 'other'; }, x => { x.config.planModels.codex.id = 'another'; },
  ]) {
    const x = fixture();
    assert.equal(x.jobs.request(rain).ok, true);
    await tick();
    change(x);
    x.prompts[0].answer.open('PADDLE CATCH');
    await tick();
    assert.equal(x.children.length, 0);
    assert.equal(x.jobs.active(), false);
    assert.equal(x.jobs.state().running, false);
  }
});

test('Stop before provider dispatch cancels the queued plan and clears planning state', async () => {
  const x = fixture();
  assert.equal(x.jobs.request(snake).ok, true);
  x.jobs.stop();
  await tick();
  assert.equal(x.prompts.length, 0);
  assert.equal(x.jobs.active(), false);
  assert.equal(x.jobs.state().running, false);
  assert.notEqual(x.jobs.state().planning, true);
});

test('A spoken stop aborts planning and a late answer cannot supersede the next typed Job', async t => {
  const x = windowJob(t);
  assert.equal((await x.service.call('run', {task:snake})).ok, true);
  await tick();
  const first = x.prompts[0];
  assert.equal((await x.service.call('run', {task:rain})).ok, false);
  assert.equal(x.prompts.length, 1);
  assert.equal((await x.service.say('stop', {spoken:true})).ok, true);
  assert.equal(first.prompt.signal.aborted, true);
  assert.equal(x.jobs.active(), false);
  assert.equal((await x.service.call('run', {task:rain})).ok, true);
  await tick();
  const second = x.prompts[1];
  const before = x.events.length;
  first.answer.open('GRID WORM');
  await tick();
  assert.equal(x.events.length, before);
  assert.equal(x.children.length, 0);
  assert.equal(second.prompt.signal.aborted, false);
  second.answer.open('PADDLE CATCH');
  await tick();
  assert.equal(x.children.length, 1);
  assert.deepEqual(x.children[0].args, ['--rain']);
});

test('A controller startup exception leaves no active or planning state', async () => {
  const x = fixture();
  x.throwStart = true;
  assert.equal(x.jobs.request(snake).ok, true);
  await tick();
  x.prompts[0].answer.open('GRID WORM');
  await tick();
  assert.equal(x.jobs.active(), false);
  assert.equal(x.jobs.state().running, false);
  assert.notEqual(x.jobs.state().planning, true);
  assert.equal(x.children.length, 0);
});

test('A different ordinary Job still reaches the regular shortcut dispatcher', async t => {
  const x = windowJob(t);
  const job = await x.service.run({task:'undo'});
  assert.equal(job.ok, true);
  await job.done;
  assert.deepEqual(x.desk.combos, ['cmd+z']);
  assert.equal(x.prompts.length, 0);
  assert.equal(x.children.length, 0);
});

test('The floating bar accepts short play requests without allowing a different site', async () => {
  for (const q of ['Play snake', 'play snake game', 'Play Snake in Brave', 'Please play the snake game on Brave browser.']) {
    assert.deepEqual(scope(q),{tool:'grid',level:null,goal:30});
  }
  for(const q of ['play snake with login','play snake and send a message','play snake on other.test','stop playing snake','play snake at brave.test','play snake using the terminal','snake']){
    assert.equal(scope(q),null);
  }
  const x=fixture();
  x.config.backend='other';
  assert.equal(x.jobs.request('Play Snake').ok,false);
  assert.equal(x.prompts.length,0);
});
