#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const cli = path.join(root, 'scripts/dw.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-library-'));
const sessionsDir = path.join(temp, 'sessions');
const workflowsDir = path.join(temp, 'workflows');
const env = {
  ...process.env,
  DW_SESSIONS_DIR: sessionsDir,
  DW_WORKFLOWS_DIR: workflowsDir,
};
const checks = [];

const artifact = path.join(temp, 'artifact.txt');
fs.writeFileSync(artifact, 'verified output\n');

function invoke(args, expectSuccess = true, json = true) {
  const result = spawnSync(process.execPath, [cli, ...args, ...(json ? ['--json'] : [])], {
    cwd: temp,
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.ifError(result.error);
  assert.equal(result.status === 0, expectSuccess, `args=${args.join(' ')}\nstdout=${result.stdout}\nstderr=${result.stderr}`);
  if (!json) return result.stdout.trim();
  return JSON.parse((result.stdout || result.stderr).trim());
}

function makeWorkflow(filename, title, subject, extra = '') {
  const dest = path.join(temp, filename);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const content = [
    `# ${title}`,
    '',
    '## Task scope',
    `originalRequest: "Run ${title}"`,
    `subject: ${subject}`,
    'mode: implementation',
    extra,
    '',
    '```mermaid',
    'flowchart TD',
    '    START["Start"]:::start',
    '    WORK["Do work"]:::exec',
    '    DONE["End"]:::end',
    '    START --> WORK',
    '    WORK --> DONE',
    '```',
    '',
    '## WORK',
    `Complete work for ${title}.`,
    '',
  ].join('\n');
  fs.writeFileSync(dest, content, 'utf8');
  return dest;
}

function finishSession(runRes) {
  invoke([
    'submit',
    '--session', runRes.sessionId,
    '--attempt', runRes.output.attemptId,
    '--summary', 'Done',
    '--artifact', artifact,
    '--verify', 'true',
    '--verdict', 'pass',
    '--evidence', 'Verified artifact',
  ]);
  const done = invoke(['run', '--session', runRes.sessionId]);
  assert.equal(done.output.type, 'end');
  return done;
}

try {
  // 1. Empty state
  const empty = invoke(['list']);
  assert.equal(empty.ok, true);
  assert.equal(empty.count, 0);
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.workflows, []);
  assert.match(invoke(['list'], true, false), /No workflows found/);
  checks.push('list handles empty library and session directories cleanly');

  // 2. Historical sessions: deduplication by workflowId and by flowVersion, plus corrupt file tolerance
  const flowA = makeWorkflow('flow-a.md', 'Release Check', 'Service health check');
  const docA = invoke(['doctor', flowA]);
  assert.equal(docA.valid, true);
  const wfIdA = docA.workflowId;
  assert.match(wfIdA, /^wf_/);

  const runA1 = invoke(['run', flowA]);
  finishSession(runA1);
  const runA2 = invoke(['run', flowA]);
  assert.equal(runA2.output.type, 'exec');

  // Flow without workflowId (doctor not called)
  const flowNoId = makeWorkflow('no-id.md', 'Quick Audit', 'Local audit check');
  const runNoId1 = invoke(['run', flowNoId]);
  const runNoId2 = invoke(['run', flowNoId]);
  finishSession(runNoId2);

  // Corrupt JSON in sessions dir should not crash list
  fs.writeFileSync(path.join(sessionsDir, 'deadbeefdeadbeef.json'), '{not-valid-json');
  fs.writeFileSync(path.join(sessionsDir, 'notes.json'), '{"unrelated":true}');

  const listedSessions = invoke(['list']);
  assert.equal(listedSessions.count, 2);
  const itemA = listedSessions.workflows.find(w => w.workflowId === wfIdA);
  assert.ok(itemA);
  assert.equal(itemA.ref, wfIdA);
  assert.deepEqual(itemA.sources, ['session']);
  assert.equal(itemA.title, 'Release Check');
  assert.equal(itemA.subject, 'Service health check');
  assert.equal(itemA.nodeCount, 3);
  assert.equal(itemA.execCount, 1);
  assert.equal(itemA.runCount, 2);
  assert.equal(itemA.latestSessionId, runA2.sessionId);
  assert.equal(itemA.latestStatus, 'running');

  const itemNoId = listedSessions.workflows.find(w => w.title === 'Quick Audit');
  assert.ok(itemNoId);
  assert.equal(itemNoId.ref, `session:${runNoId2.sessionId}`);
  assert.equal(itemNoId.runCount, 2);
  assert.equal(itemNoId.latestStatus, 'finished');
  checks.push('list deduplicates historical sessions by workflowId and flowVersion and tolerates corrupt files');

  // 3. Save from file (without mutating original) with discovery metadata and from session
  const templateFile = makeWorkflow('templates/code-review.md', 'Code Review Flow', 'Pull request review');
  const templateBefore = fs.readFileSync(templateFile, 'utf8');
  const saved1 = invoke([
    'save', templateFile,
    '--name', 'code-review',
    '--description', 'Use when reviewing pull requests for defects and test coverage',
    '--tags', 'review, pr, quality',
  ]);
  assert.equal(saved1.ok, true);
  assert.equal(saved1.name, 'code-review');
  assert.equal(saved1.overwritten, false);
  assert.equal(saved1.description, 'Use when reviewing pull requests for defects and test coverage');
  assert.deepEqual(saved1.tags, ['review', 'pr', 'quality']);
  assert.match(saved1.workflowId, /^wf_/);
  assert.equal(fs.readFileSync(templateFile, 'utf8'), templateBefore, 'save must not mutate original file');
  assert.ok(fs.existsSync(saved1.filePath));
  assert.equal(invoke(['doctor', saved1.filePath]).valid, true, 'saved copy with description/tags must stay doctor-valid');

  // Reject duplicate save without --force; allow with --force
  assert.match(invoke(['save', templateFile, '--name', 'code-review'], false).error, /already exists/);
  const savedForce = invoke([
    'save', templateFile,
    '--name', 'code-review',
    '--description', 'Use when reviewing pull requests for defects and test coverage',
    '--tags', 'review, pr, quality',
    '--force',
  ]);
  assert.equal(savedForce.overwritten, true);

  // Reject invalid workflow names and invalid workflow files
  for (const badName of ['../escape', 'has space', '0123456789abcdef', '.hidden', 'a/b']) {
    assert.match(invoke(['save', templateFile, '--name', badName], false).error, /Invalid workflow name/);
  }
  const broken = path.join(temp, 'broken.md');
  fs.writeFileSync(broken, '# Not a workflow\nJust prose.\n');
  assert.match(invoke(['save', broken, '--name', 'broken'], false).error, /validation failed/i);

  // Save from historical session without workflowId — should merge cleanly in `list`!
  const savedFromSession = invoke(['save', runNoId2.sessionId, '--name', 'quick-audit']);
  assert.equal(savedFromSession.ok, true);
  assert.match(savedFromSession.workflowId, /^wf_/);
  checks.push('save validates workflows, injects workflowId into saved copy, enforces name/overwrite rules, and supports saving from sessions');

  // 4. Unified list merging, saved-first ranking, discovery fields, source filters, dir scan, multi-token search, limit, ls alias
  const all = invoke(['list']);
  assert.equal(all.count, 3, 'saved quick-audit must merge with its historical sessions rather than duplicate');
  assert.ok(all.workflows[0].sources.includes('saved') && all.workflows[1].sources.includes('saved'),
    'saved workflows must rank ahead of session-only workflows');
  assert.deepEqual(all.workflows[2].sources, ['session']);
  const mergedAudit = all.workflows.find(w => w.name === 'quick-audit');
  assert.ok(mergedAudit);
  assert.deepEqual(mergedAudit.sources, ['saved', 'session']);
  assert.equal(mergedAudit.runCount, 2);
  assert.equal(mergedAudit.latestStatus, 'finished');
  assert.deepEqual(mergedAudit.stages, ['Do work']);

  const savedCodeReview = all.workflows.find(w => w.name === 'code-review');
  assert.equal(savedCodeReview.description, 'Use when reviewing pull requests for defects and test coverage');
  assert.deepEqual(savedCodeReview.tags, ['review', 'pr', 'quality']);
  assert.deepEqual(savedCodeReview.stages, ['Do work']);

  const onlySaved = invoke(['ls', '--source', 'saved']);
  assert.deepEqual(onlySaved.workflows.map(w => w.name).sort(), ['code-review', 'quick-audit']);

  const onlySessions = invoke(['list', '--source', 'sessions']);
  assert.equal(onlySessions.count, 2);

  // --dir scan finds valid workflows and ignores non-workflow markdown
  const scanDir = path.join(temp, 'scan-root');
  fs.mkdirSync(scanDir, { recursive: true });
  fs.writeFileSync(path.join(scanDir, 'README.md'), '# Regular readme\nNo mermaid here.\n');
  makeWorkflow('scan-root/nested/deploy.md', 'Deploy Pipeline', 'Production rollout');
  const dirList = invoke(['list', '--dir', scanDir]);
  assert.equal(dirList.count, 1);
  assert.equal(dirList.workflows[0].title, 'Deploy Pipeline');
  assert.deepEqual(dirList.workflows[0].sources, ['dir']);

  // Multi-token search across description, tags, stages, and title
  const searchRes = invoke(['list', '--search', 'defects quality']);
  assert.equal(searchRes.count, 1);
  assert.equal(searchRes.workflows[0].name, 'code-review');

  const createPrompt = invoke(['create', 'Review a pull request']).prompt;
  assert.match(createPrompt, /list --json/);

  const limitRes = invoke(['list', '--limit', '1']);
  assert.equal(limitRes.count, 1);
  assert.equal(limitRes.total, 3);
  assert.match(invoke(['list', '--limit', '0'], false).error, /limit/i);
  checks.push('list/ls prioritizes saved workflows, exposes description/tags/stages, and supports multi-token search and filters');

  // 5. Export & show
  const shown = invoke(['show', 'code-review']);
  assert.equal(shown.ok, true);
  assert.equal(shown.source, 'saved');
  assert.match(shown.flowText, /# Code Review Flow/);

  const exportedPath = path.join(temp, 'exported-review.md');
  const exp = invoke(['export', 'code-review', '--out', exportedPath]);
  assert.equal(exp.out, exportedPath);
  assert.equal(fs.readFileSync(exportedPath, 'utf8'), shown.flowText);
  assert.match(invoke(['export', 'code-review', '--out', exportedPath], false).error, /already exists/);
  assert.equal(invoke(['export', 'code-review', '--out', exportedPath, '--force']).ok, true);

  // Export safety checks
  assert.match(invoke(['export', 'code-review', '--out', saved1.filePath, '--force'], false).error, /Refusing to overwrite source/);
  assert.match(invoke(['export', 'code-review', '--out', path.join(sessionsDir, 'bad.md'), '--force'], false).error, /sessions directory/);

  // Export from workflowId and session:<id>
  const expById = invoke(['export', wfIdA]);
  assert.equal(expById.workflowId, wfIdA);
  const expBySession = invoke(['export', `session:${runA1.sessionId}`]);
  assert.equal(expBySession.workflowId, wfIdA);
  checks.push('export/show prints and materializes workflows safely from saved names, workflowIds, and sessions');

  // 6. Reuse via run, status, view
  const previewSaved = invoke(['status', 'code-review']);
  assert.equal(previewSaved.display.phase, 'not-started');
  const previewById = invoke(['status', wfIdA]);
  assert.equal(previewById.display.phase, 'not-started');
  // status <sessionId> still inspects the live session!
  const inspectSession = invoke(['status', runA2.sessionId]);
  assert.equal(inspectSession.display.phase, 'running');

  const viewSaved = invoke(['view', 'code-review', '--out', path.join(temp, 'code-review-preview.html')]);
  assert.equal(viewSaved.display.phase, 'not-started');
  assert.ok(fs.existsSync(viewSaved.reportPath));

  // Direct run by saved name
  const runSaved = invoke(['run', 'code-review']);
  assert.equal(runSaved.output.type, 'exec');
  assert.match(runSaved.output.prompt, /Code Review Flow/);
  finishSession(runSaved);

  const afterRunSaved = invoke(['list', '--search', 'code-review']);
  assert.equal(afterRunSaved.workflows[0].runCount, 1);
  assert.equal(afterRunSaved.workflows[0].latestStatus, 'finished');
  assert.deepEqual(afterRunSaved.workflows[0].sources, ['saved', 'session']);

  // Direct run by workflowId (historical session)
  const runById = invoke(['run', wfIdA]);
  assert.notEqual(runById.sessionId, runA1.sessionId);
  assert.notEqual(runById.sessionId, runA2.sessionId);
  assert.equal(runById.output.type, 'exec');

  // Direct run by session:<id>
  const runFromSession = invoke(['run', `session:${runNoId1.sessionId}`]);
  assert.notEqual(runFromSession.sessionId, runNoId1.sessionId);
  assert.equal(runFromSession.output.type, 'exec');

  // Bare 16-hex session ID in `run` must NOT silently spawn a new session; it must guide the user
  const bareSessionErr = invoke(['run', runA2.sessionId], false);
  assert.match(bareSessionErr.error, /run --session/);
  assert.match(bareSessionErr.error, /run session:/);

  checks.push('run, status, and view reuse saved names, workflowIds, and session:<id> while guarding bare session IDs');

  console.log(JSON.stringify({ ok: true, node: process.version, checks }, null, 2));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
