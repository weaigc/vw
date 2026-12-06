#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const cli = path.resolve(__dirname, '../scripts/dw.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-display-'));
const sessions = path.join(temp, 'sessions');
const env = { ...process.env, DW_SESSIONS_DIR: sessions };
const checks = [];
function call(args, json = true) {
  const r = spawnSync(process.execPath, [cli, ...args, ...(json ? ['--json'] : [])], {
    cwd: temp, env, encoding: 'utf8', timeout: 20000,
  });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  if (!json) return r.stdout.trim();
  const result = JSON.parse(r.stdout);
  if (args[0] === 'run') {
    assert.ok(fs.existsSync(result.imagePath));
    assert.match(result.progressReminder, /Show imagePath directly as an SVG/);
    assert.match(result.progressReminder, result.output.type === 'end'
      ? /HTML task report/ : /before executing or delegating/);
  }
  return result;
}
function workflow(name, graph, sections) {
  const file = path.join(temp, name + '.md');
  fs.writeFileSync(file, '# Display test\n\n## Task scope\nsubject: Display tests\nmode: implementation\n\n```mermaid\nflowchart TD\n' + graph + '\n```\n\n' + sections);
  return file;
}
const graph = 'START["Start"]:::start\nWORK["Work"]:::exec\nDONE["End"]:::end\nSTART --> WORK\nWORK --> DONE';
function status(display, id) { return display.nodes.find(n => n.id === id).status; }
function advance(r, ...flags) { return call(['run', '--session', r.sessionId, ...flags]); }
const artifact = path.join(temp, 'artifact.txt');
fs.writeFileSync(artifact, 'verified');
function submit(r, verdict = 'pass', attempt = r.output.attemptId) {
  return call(['submit', '--session', r.sessionId, '--attempt', attempt, '--summary', 'Work result',
    '--verdict', verdict, '--evidence', 'Inspected result',
    ...(verdict === 'pass' ? ['--artifact', artifact, '--verify', 'true'] : [])]);
}
try {
  const file = workflow('serial', graph, '## WORK\nDo work.\n');
  assert.match(call(['run', file], false), /Progress: Show imagePath directly as an SVG/);
  fs.rmSync(sessions, { recursive: true });
  const original = fs.readFileSync(file, 'utf8');
  const preview = call(['status', file]);
  assert.equal(preview.display.phase, 'not-started');
  assert.ok(preview.display.nodes.every(n => n.status === 'todo'));
  assert.equal(call(['status', file], false), preview.display.markdown);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(fs.existsSync(sessions), false);
  assert.match(preview.display.markdown, /```mermaid\nflowchart TD/);
  assert.match(preview.display.mermaid, /⏳"\]:::dw_todo/);
  assert.doesNotMatch(preview.display.markdown, /未开始|已完成|进行中|失败|暂停|阻塞|跳过|停止/);
  assert.match(preview.display.mermaid, /fill:#fef9c3/);
  checks.push('pre-execution status is deterministic and creates no session or workflow writes');
  const previewImage = call(['status', file, '--image']);
  const previewSvg = fs.readFileSync(previewImage.imagePath, 'utf8');
  fs.rmSync(path.dirname(previewImage.imagePath), { recursive: true });
  assert.match(previewSvg, /^<svg/);
  assert.match(previewSvg, /Work · ⏳/);
  assert.match(previewSvg, /fill="#f1f5f9"/);
  assert.equal(fs.existsSync(sessions), false);
  assert.equal(fs.readFileSync(file, 'utf8'), original);


  let r = call(['run', file]);
  assert.match(fs.readFileSync(r.imagePath, 'utf8'), /Work · 🔄/);
  assert.ok(r.output.attemptId);
  assert.equal(status(r.display, 'START'), 'done');
  assert.equal(status(r.display, 'WORK'), 'doing');
  assert.equal(status(r.display, 'DONE'), 'todo');
  const snapshot = fs.readFileSync(r.stateFile, 'utf8');
  assert.deepEqual(call(['status', r.sessionId]).display, r.display);
  const runningImage = call(['status', r.sessionId, '--image']);
  const runningSvg = fs.readFileSync(runningImage.imagePath, 'utf8');
  fs.rmSync(path.dirname(runningImage.imagePath), { recursive: true });
  assert.match(runningSvg, /Work · 🔄/);
  assert.match(runningSvg, /Start · ✅/);
  assert.match(runningSvg, /fill="#dbeafe"/);
  checks.push('standalone SVG follows preview and session state without advancing the workflow');

  assert.equal(fs.readFileSync(r.stateFile, 'utf8'), snapshot);
  assert.equal(JSON.parse(snapshot).display, undefined);
  const draft = submit(r);
  assert.equal(status(draft.display, 'WORK'), 'doing');
  assert.equal(status(call(['status', r.sessionId]).display, 'WORK'), 'doing');
  r = advance(r);
  assert.equal(r.display.phase, 'finished');
  assert.match(fs.readFileSync(r.imagePath, 'utf8'), /Work · ✅/);
  assert.ok(r.display.nodes.every(n => n.status === 'done'));
  assert.match(r.display.mermaid, /✅"\]:::dw_done/);
  assert.doesNotMatch(r.display.markdown, /未开始|已完成|进行中|失败|暂停|阻塞|跳过|停止/);
  const report = call(['view', r.sessionId, '--out', path.join(temp, 'report.html')]);
  assert.deepEqual(report.display, r.display);
  assert.ok(fs.readFileSync(report.reportPath, 'utf8').includes(r.display.mermaid.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')));
  checks.push('run, status, submit and HTML agree; drafts stay doing until advancement seals evidence');

  r = call(['run', file]);
  const failed = submit(r, 'fail');
  assert.ok(failed.progressReminder.includes(`status ${r.sessionId} --image --json`));
  assert.match(failed.progressReminder, /separate progress message before retrying, requesting input or ending/);
  assert.equal(status(failed.display, 'WORK'), 'failed');
  assert.match(failed.display.mermaid, /❌"\]:::dw_failed/);
  r = advance(r);
  assert.equal(status(r.display, 'WORK'), 'doing');
  submit(r, 'fail'); r = advance(r);
  assert.equal(r.display.phase, 'paused');
  assert.match(fs.readFileSync(r.imagePath, 'utf8'), /Work · ❌/);
  assert.equal(status(r.display, 'WORK'), 'failed');
  r = advance(r, '--choice', 'stop', '--reason', 'User stopped');
  assert.equal(r.display.phase, 'stopped');
  assert.notEqual(status(r.display, 'WORK'), 'done');
  assert.match(r.display.markdown, /^🛑\n/);
  checks.push('failed drafts display ❌; fresh retries display 🔄; stopped failures never appear completed');

  const budgetFile = workflow('budget', graph, '## Budget\nmax_total_visits: 1\nmax_node_visits: 10\n\n## WORK\nDo work.\n');
  r = call(['run', budgetFile]);
  assert.equal(status(r.display, 'WORK'), 'paused');
  assert.match(r.display.markdown, /^🚧\n/);
  assert.ok(!r.display.mermaid.includes('Work · ❌'));
  checks.push('budget pauses are red paused states, not invented failures or successes');

  const parallel = workflow('parallel', graph.replace(':::exec', ':::exec-parallel'), '## WORK\n<!-- parallel: 2 -->\nDo work.\n');
  r = call(['run', parallel]);
  const parallelSvg = fs.readFileSync(r.imagePath, 'utf8');
  assert.match(parallelSvg, /子任务 1 · 🔄/);
  assert.match(parallelSvg, /子任务 2 · 🔄/);
  assert.match(parallelSvg, /汇合 · ⏳/);
  assert.match(r.display.mermaid, /N1 --> N1_task1[\s\S]*N1_task1 --> N1_join/);
  assert.match(r.display.mermaid, /N1 --> N1_task2[\s\S]*N1_task2 --> N1_join/);
  assert.match(r.display.mermaid, /N1_join --> N2/);
  submit(r, 'pass', r.output.parallelSlots[0].attemptId);
  assert.equal(status(call(['status', r.sessionId]).display, 'WORK'), 'doing');
  submit(r, 'fail', r.output.parallelSlots[1].attemptId);
  assert.equal(status(call(['status', r.sessionId]).display, 'WORK'), 'failed');
  r = advance(r);
  assert.equal(status(r.display, 'WORK'), 'doing');
  assert.deepEqual(r.display.nodes.find(node => node.id === 'WORK').subtasks, ['done', 'doing']);
  for (const slot of r.output.parallelSlots) submit(r, 'pass', slot.attemptId);
  r = advance(r);
  assert.equal(status(r.display, 'WORK'), 'done');
  checks.push('parallel display requires every slot; a fresh failed-slot retry clears stale ❌');

  const branch = workflow('branch', 'START["Start"]:::start\nPICK{"Choose"}:::human\nLEFT["Left"]:::exec\nRIGHT["Right"]:::exec\nDONE["End"]:::end\nSTART --> PICK\nPICK -- left --> LEFT\nPICK -- right --> RIGHT\nLEFT --> DONE\nRIGHT --> DONE', '## LEFT\nLeft work.\n\n## RIGHT\nRight work.\n');
  r = call(['run', branch]);
  assert.equal(status(r.display, 'PICK'), 'doing');
  r = advance(r, '--choice', 'left', '--reason', 'Delegated choice');
  assert.equal(status(r.display, 'RIGHT'), 'skipped');
  const branchSvg = fs.readFileSync(r.imagePath, 'utf8');
  assert.match(branchSvg, /Left · 🔄/);
  assert.match(branchSvg, /Right · ⏭️/);
  assert.match(r.display.mermaid, /Right · ⏭️"\]:::dw_skipped/);
  checks.push('gate shapes and labeled edges are preserved; skipped branches are never marked completed');

  const hostile = workflow('labels', graph.replace('Work', 'Text <script>alert(1)</script> #34; `tick`'), '## WORK\nDo work.\n');
  const display = call(['status', hostile]).display;
  assert.ok(!display.mermaid.includes('<script>'));
  assert.ok(!display.mermaid.includes('`tick`'));
  assert.match(display.mermaid, /#60;script#62;/);
  assert.match(display.mermaid, /#35;34;/);
  assert.ok(!display.mermaid.includes(':::end'));
  checks.push('labels are escaped and safe generated aliases avoid Mermaid keywords and executable directives');
  console.log(JSON.stringify({ ok: true, checks }, null, 2));
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
