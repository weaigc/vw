#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dynamic-workflow-test-'));
const isolated = path.join(temp, 'skill with spaces');
fs.mkdirSync(isolated);
fs.writeFileSync(path.join(temp, 'package.json'), '{"type":"module"}');
const cli = path.join(isolated, 'dw.cjs');
fs.copyFileSync(path.join(root, 'scripts', 'dw.cjs'), cli);
const env = { ...process.env, DW_SESSIONS_DIR: path.join(temp, 'sessions'), NODE_PATH: '' };
const checked = [];

function invoke(args, expectSuccess = true, json = true) {
  const result = spawnSync(process.execPath, [cli, ...args, ...(json ? ['--json'] : [])], {
    cwd: temp, env, encoding: 'utf8', timeout: 20000,
  });
  assert.ifError(result.error);
  assert.equal(result.status === 0, expectSuccess, result.stderr || result.stdout);
  if (!json) return result.stdout.trim();
  return JSON.parse((result.stdout || result.stderr).trim());
}

function workflow(name, graph, sections) {
  const file = path.join(temp, name + '.md');
  fs.writeFileSync(file, '# Smoke test\n\n## Task scope\noriginalRequest: Test bundled engine\nsubject: Isolated files\nmode: implementation\n\n```mermaid\nflowchart TD\n' + graph + '\n```\n\n' + sections);
  assert.equal(invoke(['doctor', file]).valid, true);
  return file;
}

const artifact = path.join(temp, 'verified artifact.txt');
fs.writeFileSync(artifact, 'verified\n');
const verification = 'test:' + JSON.stringify(['-f', artifact]);

function submission(session, attempt, verdict, checks = [], file = artifact) {
  return ['submit', '--session', session, '--attempt', attempt,
    '--summary', 'Test artifact', '--artifact', file, ...checks,
    '--verdict', verdict, '--evidence', 'Test evidence'];
}

function submit(session, attempt, verdict = 'pass', verify = verification, success = true) {
  return invoke(submission(session, attempt, verdict, ['--verify', verify]), success);
}

function concurrently(args) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [cli, ...args, '--json'], { cwd: temp, env, timeout: 40_000 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(JSON.parse(stdout));
    });
  });
}

function advance(session, ...args) {
  return invoke(['run', '--session', session, ...args]);
}

async function main() {
  try {
    assert.equal(invoke(['--version'], true, false), '3.0.10');
    const description = 'Keep this request verbatim: summarize a local project.';
    assert.ok(invoke(['create', description]).prompt.includes(description));
    checked.push('standalone bundle inside an ES module project');

    const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
    const example = skill.match(/````markdown\n([\s\S]*?)\n````/);
    assert.ok(example, 'Copyable workflow example is present');
    const examplePath = path.join(temp, 'documented-example.md');
    fs.writeFileSync(examplePath, example[1]);
    assert.equal(invoke(['doctor', examplePath]).valid, true);
    checked.push('workflow example copied directly from SKILL.md');

    const linear = workflow('linear', 'START["Start"]:::start\nWORK["Work"]:::exec\nDONE["End"]:::end\nSTART --> WORK\nWORK --> DONE', '## WORK\nProduce a test artifact.\n');
    let result = invoke(['run', linear]);
    const session = result.sessionId;
    const attempt = result.output.attemptId;
    assert.equal(result.output.type, 'exec');
    const rejected = submit(session, attempt, 'pass', 'node:["-e","process.exit(7)"]', false);
    assert.equal(rejected.ok, false);
    const unsubmitted = JSON.parse(fs.readFileSync(result.stateFile, 'utf8'));
    assert.equal(unsubmitted.execution.attempts[0].handoff, undefined);
    assert.equal(submit(session, attempt).ok, true);
    result = advance(session);
    assert.equal(result.output.type, 'end');
    assert.equal(JSON.parse(fs.readFileSync(result.stateFile, 'utf8')).finished, true);
    invoke(['run', '--session', session, '--choice', 'retry'], false);
    checked.push('verification rejection, submit, sealed completion, no revival');

    const report = path.join(temp, 'report.html');
    assert.equal(invoke(['view', session, '--out', report]).ok, true);
    const html = fs.readFileSync(report, 'utf8');
    assert.ok(html.includes(':::dw_done'));
    assert.ok(!html.includes(':::end'));
    checked.push('HTML report generation and reserved class sanitization');

    const gate = workflow('gate', 'START["Start"]:::start\nWORK["Work"]:::exec\nCHECK{"Accept?"}:::judge\nFIX["Repair"]:::exec\nDONE["End"]:::end\nSTART --> WORK\nWORK --> CHECK\nCHECK -- pass --> DONE\nCHECK -- fail --> FIX\nFIX --> CHECK', '## WORK\nProduce a test artifact.\n\n## CHECK\nReview the artifact.\n\n### pass\nArtifact meets requirements.\n\n### fail\nArtifact needs repair.\n\n## FIX\nCorrect the identified defect.\n');
    result = invoke(['run', gate]);
    const gateSession = result.sessionId;
    submit(gateSession, result.output.attemptId);
    assert.match(advance(gateSession).output.judge_prompt, /Artifact meets requirements/);
    result = advance(gateSession, '--choice', 'fail', '--reason', 'Test repair routing');
    assert.equal(result.output.id, 'FIX');
    submit(gateSession, result.output.attemptId);
    assert.equal(advance(gateSession).output.id, 'CHECK');
    assert.equal(advance(gateSession, '--choice', 'pass', '--reason', 'Repaired').output.type, 'end');
    checked.push('judge fail, repair, recheck, pass');

    const parallel = workflow('parallel', 'START["Start"]:::start\nWORK["Parallel"]:::exec-parallel\nDONE["End"]:::end\nSTART --> WORK\nWORK --> DONE', '## WORK\n<!-- parallel: 2 -->\nProduce a test artifact per slot.\n');
    result = invoke(['run', parallel]);
    const parallelSession = result.sessionId;
    const ids = result.output.parallelAttemptIds;
    assert.equal(ids.length, 2);
    submit(parallelSession, ids[0]);
    assert.equal(advance(parallelSession).output.type, 'exec-parallel');
    submit(parallelSession, ids[1]);
    assert.equal(advance(parallelSession).output.type, 'end');
    checked.push('parallel waits for all accepted slots');

    const verifiedParallel = workflow('verified-parallel',
      'START["Start"]:::start\nWORK["Parallel"]:::exec-parallel\nMERGE["Merge"]:::exec\nDONE["End"]:::end\nSTART --> WORK\nWORK --> MERGE\nMERGE --> DONE',
      '## WORK\n<!-- parallel: 5\nslotResults: results\nrequiredText: ["## Sources"]\n-->\nProduce sources.\n\n## MERGE\n<!-- inputs: [results] -->\n{{results}}\n');
    result = invoke(['run', verifiedParallel]);
    const batch = result.sessionId;
    const slots = result.output.parallelSlots;
    const files = slots.map(({ slot }) => {
      const file = path.join(temp, `slot-${slot}.md`);
      fs.writeFileSync(file, `## Sources\nslot ${slot}\n`);
      return file;
    });
    const failedSlot = 2;
    const rejectedPass = submission(batch, slots[failedSlot].attemptId, 'pass', ['--verify', verification]);
    assert.equal(invoke(rejectedPass, false).ok, false);
    invoke(['run', '--session', batch, '--choice', ''], false);
    const submissions = await Promise.all(slots.map(({ slot, attemptId }) =>
      concurrently(submission(batch, attemptId, slot === failedSlot ? 'fail' : 'pass', [], files[slot]))));
    assert.ok(submissions.every(submission => submission.ok));
    result = advance(batch);
    assert.equal(result.output.parallelSlots.length, 1);
    assert.equal(result.output.parallelSlots[0].slot, failedSlot);
    assert.notEqual(result.output.parallelSlots[0].attemptId, slots[failedSlot].attemptId);
    invoke(submission(batch, result.output.parallelSlots[0].attemptId, 'pass', [], files[failedSlot]));
    result = advance(batch);
    assert.equal(result.output.id, 'MERGE');
    assert.deepEqual(JSON.parse(result.output.prompt).map(slot => slot.artifacts[0]), files);
    assert.equal(JSON.parse(fs.readFileSync(result.stateFile, 'utf8')).execution.attempts.length, 7);
    checked.push('mandatory evidence, five concurrent submissions, isolated retry, and ordered slot results');

    const changed = invoke(['run', verifiedParallel]);
    const changedFile = path.join(temp, 'changed.md');
    fs.writeFileSync(changedFile, '## Sources');
    for (const { slot, attemptId } of changed.output.parallelSlots) {
      invoke(submission(changed.sessionId, attemptId, 'pass', [], slot === 4 ? changedFile : files[slot]));
    }
    fs.writeFileSync(changedFile, 'Sources removed');
    assert.deepEqual(advance(changed.sessionId).output.parallelSlots.map(slot => slot.slot), [4]);
    checked.push('mandatory evidence is rechecked before advancing');

    // A sealed success must still be valid when another slot finishes retrying.
    for (const damage of ['delete', 'modify']) {
      const retained = invoke(['run', verifiedParallel]);
      const retainedSlots = retained.output.parallelSlots;
      const retainedFiles = retainedSlots.map(({ slot }) => {
        const file = path.join(temp, `${damage}-retained-${slot}.md`);
        fs.writeFileSync(file, `## Sources\noriginal slot ${slot}\n`);
        return file;
      });
      for (const { slot, attemptId } of retainedSlots) {
        if (slot === 4) {
          invoke(['submit', '--session', retained.sessionId, '--attempt', attemptId,
            '--summary', 'Worker failed', '--verdict', 'fail', '--evidence', 'No artifact available']);
        } else {
          invoke(submission(retained.sessionId, attemptId, 'pass', [], retainedFiles[slot]));
        }
      }
      const retry = advance(retained.sessionId);
      assert.deepEqual(retry.output.parallelSlots.map(slot => slot.slot), [4]);
      const sealed = JSON.parse(fs.readFileSync(retained.stateFile, 'utf8'));
      const history = sealed.execution.attempts.filter(a => a.sealed && a.status === 'completed');
      if (damage === 'delete') fs.unlinkSync(retainedFiles[0]);
      else fs.writeFileSync(retainedFiles[0], '## Sources\nchanged but required text still present\n');
      invoke(submission(retained.sessionId, retry.output.parallelSlots[0].attemptId, 'pass', [], retainedFiles[4]));
      let repair = advance(retained.sessionId);
      // The invalidation counts as a second failed round and preserves the pause policy.
      assert.deepEqual(repair.output.choices, ['retry', 'stop']);
      const paused = JSON.parse(fs.readFileSync(retained.stateFile, 'utf8'));
      assert.equal(paused.vmState.currentNodeId, 'WORK');
      assert.deepEqual(paused.vmState.pendingParallelSlots, [0]);
      assert.equal(paused.vmState.acceptedParallelAttempts.length, 4);
      assert.ok(!paused.vmState.acceptedParallelAttempts.includes(retainedSlots[0].attemptId));
      for (const original of history) {
        assert.deepEqual(paused.execution.attempts.find(a => a.id === original.id), original);
      }
      repair = advance(retained.sessionId, '--choice', 'retry', '--reason', 'Repair invalidated evidence');
      assert.deepEqual(repair.output.parallelSlots.map(slot => slot.slot), [0]);
      assert.notEqual(repair.output.parallelSlots[0].attemptId, retainedSlots[0].attemptId);
      fs.writeFileSync(retainedFiles[0], '## Sources\nrepaired evidence\n');
      invoke(submission(retained.sessionId, repair.output.parallelSlots[0].attemptId, 'pass', [], retainedFiles[0]));
      const merged = advance(retained.sessionId);
      assert.equal(merged.output.id, 'MERGE');
      assert.deepEqual(JSON.parse(merged.output.prompt).map(slot => slot.artifacts[0]), retainedFiles);
      assert.equal(JSON.parse(fs.readFileSync(retained.stateFile, 'utf8')).execution.attempts.length, 8);
    }
    checked.push('deleted or modified retained evidence retries only the invalidated slot and preserves sealed history');

    const contracts = workflow('contracts',
      'START["Start"]:::start\nMAKE["Make"]:::exec\nUSE["Use"]:::exec\nDONE["End"]:::end\nSTART --> MAKE\nMAKE --> USE\nUSE --> DONE',
      '## MAKE\n<!-- outputs: [reportPath] -->\nWrite a report.\n\n## USE\n<!-- inputs: [reportPath] -->\nRead {{reportPath}}.\n');
    result = invoke(['run', contracts]);
    const contractSession = result.sessionId;
    const producer = result.output.attemptId;
    const draftBefore = fs.readFileSync(result.stateFile, 'utf8');
    assert.match(submit(contractSession, producer, 'pass', verification, false).errors.join(' '), /outputs.*reportPath/i);
    assert.equal(fs.readFileSync(result.stateFile, 'utf8'), draftBefore);
    invoke([...submission(contractSession, producer, 'pass', ['--verify', verification]),
      '--context', JSON.stringify({ reportPath: artifact })]);
    const producerAccepted = fs.readFileSync(result.stateFile, 'utf8');
    // Simulate an old session accepted before runtime output checks existed.
    const legacy = JSON.parse(producerAccepted);
    delete legacy.execution.attempts[0].handoff.context;
    fs.writeFileSync(result.stateFile, JSON.stringify(legacy, null, 2));
    const legacyBefore = fs.readFileSync(result.stateFile, 'utf8');
    const blocked = advance(contractSession);
    assert.equal(blocked.output.id, 'MAKE');
    assert.equal(blocked.output.attemptId, producer);
    assert.match(blocked.output.confirmation.validationErrors.join(' '), /outputs.*reportPath/i);
    assert.equal(fs.readFileSync(result.stateFile, 'utf8'), legacyBefore);
    invoke([...submission(contractSession, producer, 'pass', ['--verify', verification]),
      '--context', JSON.stringify({ reportPath: artifact })]);
    const consumer = advance(contractSession);
    assert.equal(consumer.output.id, 'USE');
    assert.equal(consumer.output.prompt, `Read ${artifact}.`);
    checked.push('declared outputs enforced at submission and advance; rejected passes leave a correctable attempt');

    const noEvidence = invoke(['run', contracts]);
    invoke(['submit', '--session', noEvidence.sessionId, '--attempt', noEvidence.output.attemptId,
      '--summary', 'Worker failed', '--verdict', 'fail', '--evidence', 'No artifact or context']);
    assert.equal(advance(noEvidence.sessionId).output.id, 'MAKE');
    const nullValue = invoke(['run', contracts]);
    invoke([...submission(nullValue.sessionId, nullValue.output.attemptId, 'pass', ['--verify', verification]),
      '--context', '{"reportPath":null}']);
    assert.equal(advance(nullValue.sessionId).output.prompt, 'Read null.');
    checked.push('failure needs no artifacts or outputs; explicitly supplied null remains a present context key');

    // Missing inputs in legacy state must block every kind of work dispatch and gate choice.
    for (const kind of ['exec', 'exec-parallel', 'judge', 'human']) {
      const declaration = kind === 'judge' ? 'USE{"Use"}:::judge' : `USE["Use"]:::${kind}`;
      const edges = kind === 'judge' || kind === 'human'
        ? 'USE -- yes --> DONE\nUSE -- no --> DONE' : 'USE --> DONE';
      const criteria = kind === 'judge' ? '\n### yes\nAccept.\n\n### no\nReject.\n' : '';
      const file = workflow(`input-${kind}`,
        `START["Start"]:::start\nMAKE["Make"]:::exec\n${declaration}\nDONE["End"]:::end\nSTART --> MAKE\nMAKE --> USE\n${edges}`,
        `## MAKE\n<!-- outputs: [reportPath] -->\nWrite a report.\n\n## USE\n<!-- inputs: [reportPath] -->\nRead {{reportPath}}.\n${criteria}`);
      const pending = invoke(['run', file]);
      invoke([...submission(pending.sessionId, pending.output.attemptId, 'pass', ['--verify', verification]),
        '--context', JSON.stringify({ reportPath: artifact })]);
      advance(pending.sessionId);
      const missing = JSON.parse(fs.readFileSync(pending.stateFile, 'utf8'));
      delete missing.vmState.context.reportPath;
      fs.writeFileSync(pending.stateFile, JSON.stringify(missing));
      const unchanged = fs.readFileSync(pending.stateFile, 'utf8');
      assert.match(invoke(['run', '--session', pending.sessionId], false).error, /inputs.*reportPath/i);
      if (kind === 'judge' || kind === 'human') {
        assert.match(invoke(['run', '--session', pending.sessionId, '--choice', 'yes'], false).error, /inputs.*reportPath/i);
      }
      assert.equal(fs.readFileSync(pending.stateFile, 'utf8'), unchanged);
    }
    checked.push('legacy missing inputs block exec, parallel, judge and human dispatch without partial writes');

    const transitionContract = workflow('transition-input-contract',
      'START["Start"]:::start\nMAKE["Make"]:::exec\nGATE["Choose"]:::human\nUSE["Use"]:::exec\nDONE["End"]:::end\nSTART --> MAKE\nMAKE --> GATE\nGATE -- use --> USE\nGATE -- stop --> DONE\nUSE --> DONE',
      '## MAKE\n<!-- outputs: [reportPath] -->\nWrite a report.\n\n## USE\n<!-- inputs: [reportPath] -->\nRead {{reportPath}}.\n');
    const transition = invoke(['run', transitionContract]);
    invoke([...submission(transition.sessionId, transition.output.attemptId, 'pass', ['--verify', verification]),
      '--context', JSON.stringify({ reportPath: artifact })]);
    assert.equal(advance(transition.sessionId).output.id, 'GATE');
    const transitionState = JSON.parse(fs.readFileSync(transition.stateFile, 'utf8'));
    delete transitionState.vmState.context.reportPath;
    fs.writeFileSync(transition.stateFile, JSON.stringify(transitionState));
    const transitionBefore = fs.readFileSync(transition.stateFile, 'utf8');
    assert.match(invoke(['run', '--session', transition.sessionId, '--choice', 'use'], false).error, /inputs.*reportPath/i);
    assert.equal(fs.readFileSync(transition.stateFile, 'utf8'), transitionBefore);
    checked.push('missing downstream inputs prevent attempt creation and roll back a gate decision');

    const contractParallel = workflow('parallel-contracts',
      'START["Start"]:::start\nWORK["Parallel"]:::exec-parallel\nDONE["End"]:::end\nSTART --> WORK\nWORK --> DONE',
      '## WORK\n<!-- parallel: 2\noutputs: [reportPath]\nslotResults: results\n-->\nProduce one report per slot.\n');
    result = invoke(['run', contractParallel]);
    const parallelBefore = fs.readFileSync(result.stateFile, 'utf8');
    assert.equal(submit(result.sessionId, result.output.parallelSlots[0].attemptId, 'pass', verification, false).ok, false);
    assert.equal(fs.readFileSync(result.stateFile, 'utf8'), parallelBefore);
    for (const { attemptId } of result.output.parallelSlots) {
      invoke([...submission(result.sessionId, attemptId, 'pass', ['--verify', verification]),
        '--context', JSON.stringify({ reportPath: artifact })]);
    }
    const incompleteParallel = JSON.parse(fs.readFileSync(result.stateFile, 'utf8'));
    delete incompleteParallel.execution.attempts[0].handoff.context;
    fs.writeFileSync(result.stateFile, JSON.stringify(incompleteParallel));
    const contractRetry = advance(result.sessionId);
    assert.deepEqual(contractRetry.output.parallelSlots.map(slot => slot.slot), [0]);
    invoke([...submission(result.sessionId, contractRetry.output.parallelSlots[0].attemptId, 'pass', ['--verify', verification]),
      '--context', JSON.stringify({ reportPath: artifact })]);
    assert.equal(advance(result.sessionId).output.type, 'end');
    const parallelContext = JSON.parse(fs.readFileSync(result.stateFile, 'utf8')).vmState.context;
    assert.equal(parallelContext.results.length, 2);
    assert.ok(parallelContext.results.every(slot => slot.context.reportPath === artifact));
    checked.push('parallel workers supply declared outputs while slotResults remains engine-generated');

    const missingPath = path.join(temp, 'missing-input.md');
    fs.writeFileSync(missingPath, [
      '```mermaid', 'flowchart TD', 'START["Start"]:::start', 'CHOICE{"Choose"}:::human',
      'MAKE["Make"]:::exec', 'USE["Use"]:::exec', 'DONE["End"]:::end',
      'START --> CHOICE', 'CHOICE -- build --> MAKE', 'CHOICE -- skip --> USE',
      'MAKE --> USE', 'USE --> DONE', '```', '',
      '## MAKE', '<!-- outputs: [report] -->', 'Write a report.', '',
      '## USE', '<!-- inputs: [report] -->', 'Read the report.', '',
    ].join('\n'));
    assert.match(invoke(['doctor', missingPath], false).errors.join(' '), /incoming path does not produce it/);
    checked.push('doctor rejects input missing on one reachable path');

    function pausedSession(file) {
      let current = invoke(['run', file]);
      const id = current.sessionId;
      for (let i = 0; i < 2; i++) {
        const attempts = current.output.parallelAttemptIds || [current.output.attemptId];
        for (const attemptId of attempts) submit(id, attemptId, 'fail');
        current = advance(id);
      }
      assert.deepEqual(current.output.choices, ['retry', 'stop']);
      return current;
    }

    result = pausedSession(linear);
    const pausedId = result.sessionId;
    const before = fs.readFileSync(result.stateFile, 'utf8');
    invoke(['run', '--session', pausedId], false);
    invoke(['run', '--session', pausedId, '--choice', 'unknown'], false);
    assert.equal(fs.readFileSync(result.stateFile, 'utf8'), before);
    result = advance(pausedId, '--choice', 'retry', '--reason', 'Explicit test user instruction');
    assert.equal(result.output.type, 'exec');
    assert.equal(JSON.parse(fs.readFileSync(result.stateFile, 'utf8')).vmState.failureCount, 0);
    submit(pausedId, result.output.attemptId);
    assert.equal(advance(pausedId).output.type, 'end');
    checked.push('two failures pause; explicit retry creates a fresh attempt');

    result = pausedSession(parallel);
    const stopped = advance(result.sessionId, '--choice', 'stop', '--reason', 'Explicit test user instruction');
    assert.equal(stopped.output.type, 'end');
    const stoppedState = JSON.parse(fs.readFileSync(stopped.stateFile, 'utf8'));
    assert.equal(stoppedState.finished, true);
    assert.equal(stoppedState.execution.decisions[0].branch, 'stop');
    assert.equal(stoppedState.execution.attempts.length, 4);
    checked.push('parallel failure pause and explicit stop preserve history');

    console.log(JSON.stringify({ ok: true, node: process.version, checks: checked }, null, 2));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
