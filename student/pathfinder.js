// ── LEARNING PATHWAYS · PATHFINDER ──
// The DA200 Pathfinder app (quiz-app/pathfinder, 2026-11-30) brought into the student app. Five steps:
// either/or questions → the careers still in play → the capabilities the career relies on → the courses
// that build them → the student's own course map (Year 2–4). Under them, two ways out: send it to the
// student's own Telos plan, or share it with their advisor and program chair (a mail, from the gateway).
//
// Content (questions, careers, capabilities, courses, DA200 previews) is DS&AI's: pathfinder-content.js.
// The program picker lists the four programs; the others say Coming soon until they have content.
//
// What is kept, all through the Paideia Gateway (no Supabase), for the program:
//   student_pathways         one row: role_ids [career], saved_at, pathfinder {path, role, roleName, domain, at},
//                            sent_at / sent (Telos reads it), shared_at / shared_to (taesylla_share_pathway)
//   student_pathway_courses  a row per course on the map, with its planned_year
// The DA200 app's own records (its Apps Script) are left as they are: nothing is read from or written to them.
// Answers and the map save themselves, as in the DA200 app.
//
// Uses from index.html: sbGet, TS_DB, STUDENT, showToast, catalogCourses, loadFinderData, semesterSortKey,
// goToCourse.

const TELOS_STUDENT = '../../telos/student/';   // Telos on the same site (paideia.web.app/telos/student/)

const PX_PROGRAMS = [   // the picker, in this order
  { key: 'HSS', name: 'Humanities and Social Sciences' },
  { key: 'NS', name: 'Natural Sciences' },
  { key: 'DSAI', name: 'Data Science and Artificial Intelligence', content: true },
  { key: 'BI', name: 'Business Innovation' },
];
const PX_ROLES = ['ds', 'air', 'de', 'ml', 'pm', 'ux', 'eg', 'dd'];
const PX_LVL = { Fundamentals: 0, Advanced: 1, Interdisciplinary: 2 };
const PX_PILL = { signature: '<span class="px-pill s">★ Signature</span>', core: '<span class="px-pill c">● Core</span>', recommended: '<span class="px-pill r">○ Recommended</span>' };
const PX_BANDS = [['Fundamentals', 'Exploring Data and AI', '#3B7DDD'], ['Advanced', 'Expanding Data and AI Mastery', '#5E9E3A'], ['Interdisciplinary', 'Bridging Data and AI Across Domains', '#502579']];
const PX_CREDITS = 4;
const pxE = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const px$ = s => document.querySelector('#page-pathways ' + s);
const pxWhen = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const pxYearOf = c => { const y = Number(String(c).replace(/[^0-9]/g, '')[0]); return [2, 3, 4].includes(y) ? y : 4; };
const pxBandOf = c => c.startsWith('XD') ? 2 : (['DA200', 'DA201', 'DA204'].includes(c) ? 0 : 1);

let PX = null;   // everything below; null until the page is first opened (and again after sign-out)
function pxFresh() {
  return {
    prog: 'DSAI',              // the picker's choice (PX_PROGRAMS key)
    code: null,                // the DS&AI program's code in programs (what the rows carry)
    loaded: false, loading: false, error: null,
    saveOff: '',               // '' while saving works; why not, otherwise
    // the Pathfinder state, as in the DA200 app
    path: [], node: null, result: null, sel: null, ask: null, domain: '', savedAt: null, saving: false, saveErr: '',
    jobs: new Set(), moreOpen: false,
    plan: new Map(),           // course code → year (2, 3, 4)
    stored: new Map(),         // course code → { year, rowId }: the student_pathway_courses rows as kept
    planSt: '', planAt: null, planTimer: null, planBusy: null,
    row: null,                 // the student_pathways row, as kept
    shareOpen: false, note: '', sharing: false, sending: false,
  };
}
function pxD() { return window.PF_CONTENT; }

// ── load ──
async function pxLoad() {
  if (PX.loaded || PX.loading) return;
  PX.loading = true; PX.error = null;
  try {
    if (!pxD()) throw new Error('The Pathfinder content did not load');
    loadFinderData();   // the offerings behind "Open course page"
    const programs = await sbGet('programs', 'select=code,name');
    const dsai = PX_PROGRAMS.find(p => p.content);
    PX.code = ((programs || []).find(p => String(p.name || '').trim().toLowerCase() === dsai.name.toLowerCase()) || {}).code || 'DSAI';
    PX.node = pxD().start;
    if (!STUDENT || STUDENT.preview) PX.saveOff = 'preview';
    else {
      const sid = encodeURIComponent(STUDENT.id), pc = encodeURIComponent(PX.code);
      const [rows, courses] = await Promise.all([
        sbGet('student_pathways', `student_id=eq.${sid}&program_code=eq.${pc}&select=*`),
        sbGet('student_pathway_courses', `student_id=eq.${sid}&program_code=eq.${pc}&select=id,course_id,planned_year`),
      ]);
      PX.row = (rows || [])[0] || null;
      pxRestore(PX.row);
      // the map shows the courses Pathfinder knows; any other saved course is kept and left alone
      const known = new Set(pxD().courses.map(c => c.code));
      (courses || []).forEach(r => {
        const y = Number(r.planned_year) || pxYearOf(r.course_id);
        if (!known.has(r.course_id)) return;
        PX.stored.set(r.course_id, { year: y, rowId: r.id });
        PX.plan.set(r.course_id, y);
      });
    }
    PX.loaded = true;
  } catch (e) {
    PX.error = e.message || String(e);
  }
  PX.loading = false;
  if (location.hash === '#pathways') renderPathways();
}
// a saved result puts the student back where they left off
function pxRestore(row) {
  let r = row && row.pathfinder;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { r = null; } }
  const D = pxD();
  if (!r || !Array.isArray(r.path) || !r.path.length || !D.roles[r.role]) return;
  if (!r.path.every(p => D.questions[p.q])) return;
  PX.path = r.path.map(p => ({ q: p.q, yes: !!p.yes }));
  PX.result = r.role; PX.domain = r.domain || ''; PX.savedAt = r.at || (row && row.saved_at) || null;
  PX.node = PX.path[PX.path.length - 1].q;
}

// ── save: the result when the answers land, the map a moment after each change ──
async function pxSaveResult() {
  if (PX.saveOff) { PX.saving = false; return; }
  const D = pxD(), now = new Date().toISOString();
  const pathfinder = { path: PX.path, role: PX.result, roleName: D.roles[PX.result].name, domain: PX.domain || '', at: now };
  const rows = await TS_DB.write('POST', 'student_pathways?on_conflict=student_id,program_code',
    { student_id: STUDENT.id, program_code: PX.code, role_ids: [PX.result], saved_at: now, pathfinder },
    'resolution=merge-duplicates,return=representation');
  PX.row = Object.assign({}, PX.row || {}, (rows && rows[0]) || {}, { pathfinder, saved_at: now });
  PX.savedAt = now;
}
async function pxFinish(role) {
  const D = pxD();
  if (!PX.path.some(p => p.yes && D.questions[p.q].askOnYes)) PX.domain = '';
  PX.result = role; PX.sel = null; PX.saving = true; PX.saveErr = '';
  pxRender();
  try { await pxSaveResult(); } catch (x) { PX.saveErr = x.message || 'Your result could not be saved.'; }
  PX.saving = false;
  pxRenderQ(); pxRenderOut();
}
function pxQueuePlan() {
  if (PX.saveOff) return;
  PX.planSt = 'Saving…'; pxPlanSt();
  clearTimeout(PX.planTimer);
  PX.planTimer = setTimeout(() => { PX.planTimer = null; pxFlushPlan(); }, 700);
}
// writes what changed since the last save; one run at a time
function pxFlushPlan() {
  if (PX.saveOff) return Promise.resolve();
  if (PX.planTimer) { clearTimeout(PX.planTimer); PX.planTimer = null; }
  const run = (PX.planBusy || Promise.resolve()).then(async () => {
    const st = PX.stored, sid = STUDENT.id;
    try {
      for (const [c, x] of [...st]) {
        if (PX.plan.has(c)) continue;
        await TS_DB.write('DELETE', `student_pathway_courses?id=eq.${encodeURIComponent(x.rowId)}`);
        st.delete(c);
      }
      for (const [c, y] of [...PX.plan]) {
        const x = st.get(c);
        if (!x) {
          const rows = await TS_DB.write('POST', 'student_pathway_courses', { student_id: sid, program_code: PX.code, course_id: c, planned_year: y });
          st.set(c, { year: y, rowId: ((rows && rows[0]) || {}).id });
        } else if (x.year !== y) {
          await TS_DB.write('PATCH', `student_pathway_courses?id=eq.${encodeURIComponent(x.rowId)}`, { planned_year: y });
          x.year = y;
        }
      }
      PX.planSt = 'Saved'; PX.planAt = new Date().toISOString();
    } catch (x) { PX.planSt = 'Could not save: ' + (x.message || x); throw x; }
    finally { pxPlanSt(); pxRenderOut(); }
  });
  PX.planBusy = run.catch(() => {});
  return run;
}
function pxPlanDirty() {
  if (!PX || PX.saveOff) return false;
  if (PX.plan.size !== PX.stored.size) return true;
  for (const [c, y] of PX.plan) { const x = PX.stored.get(c); if (!x || x.year !== y) return true; }
  return false;
}
// Sign-out asks first while something is still being written.
function pathwaysUnsaved() { return !!PX && (PX.saving || !!PX.planTimer || pxPlanDirty()); }
function pathwaysReset() { if (PX && PX.planTimer) clearTimeout(PX.planTimer); PX = null; }
window.addEventListener('beforeunload', (e) => { if (pathwaysUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

// ── page ──
function pxHeaderHtml() {
  return `<div class="ph-header">
      <div class="ph-greeting">Learning Pathways</div>
      <div class="ph-subline">Pathfinder: a career that fits you, the capabilities it relies on, and the courses that build them.
        Answer a few questions, then lay the courses out year by year.</div>
    </div>`;
}
function pxPickerHtml() {
  return `<div class="px-progs"><span class="px-progs-k">Program</span>
      <span class="cf-select-wrap"><select class="cf-select set" id="px-prog" aria-label="Program">${PX_PROGRAMS.map(p =>
        `<option value="${p.key}"${p.key === PX.prog ? ' selected' : ''}>${pxE(p.name)}${p.content ? '' : ' (coming soon)'}</option>`).join('')}</select></span></div>`;
}
function pxSoonHtml(p) {
  return `<div class="px-soon">
      <div class="px-soon-b">Coming soon</div>
      <div class="px-soon-t">Pathfinder for ${pxE(p.name)} is on its way</div>
      <p class="px-soon-p">The program is still setting out the careers its graduates go into and the courses that lead
        to each. Its questions, careers and courses will appear here once they are ready.</p>
      <button class="px-btn" id="px-to-dsai">Explore Data Science and Artificial Intelligence meanwhile</button>
    </div>`;
}

function renderPathways() {
  const el = document.getElementById('page-pathways');
  if (!el) return;
  if (!PX) PX = pxFresh();
  const prog = PX_PROGRAMS.find(p => p.key === PX.prog) || PX_PROGRAMS[2];
  let body;
  if (!prog.content) body = pxSoonHtml(prog);
  else if (PX.error) body = `<div class="list-card"><div class="empty-row">Unable to load Pathfinder: ${pxE(PX.error)}</div></div>`;
  else if (!PX.loaded) { body = `<div class="list-card"><div class="empty-row">Loading…</div></div>`; pxLoad(); }
  else body = `<div class="px-main">
      <section class="px-step"><div class="px-h"><h2><span class="px-lbl">Step 1</span>What do you enjoy?</h2>
        <button class="px-restart" id="px-restart"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>Start over</button></div>
        <div class="px-qstrip" id="px-qstrip"></div></section>
      <section class="px-step"><div class="px-h"><h2><span class="px-lbl">Step 2</span><span id="px-careers-t">Careers still in play</span></h2><span class="px-sub">Click any career to explore it</span></div>
        <div class="px-areas" id="px-careers"></div></section>
      <section class="px-step" id="px-caps"></section>
      <section class="px-step" id="px-crs"></section>
      <section class="px-step" id="px-plan"></section>
      <div class="px-out" id="px-out"></div>
      <div class="px-foot">Recommendations, not official tracks.${PX.saveOff === 'preview'
        ? ' A preview of the student app: your answers and course map belong to the student who is signed in, so nothing is saved from here.'
        : ' Your answers and your course map save themselves.'}</div>
    </div>`;
  el.innerHTML = pxHeaderHtml() + pxPickerHtml() + body;
  px$('#px-prog').onchange = (e) => { PX.prog = e.target.value; renderPathways(); };
  const toDsai = px$('#px-to-dsai');
  if (toDsai) toDsai.onclick = () => { PX.prog = 'DSAI'; renderPathways(); };
  if (prog.content && PX.loaded && !PX.error) {
    px$('#px-restart').onclick = () => {
      PX.path = []; PX.node = pxD().start; PX.result = PX.sel = PX.ask = null; PX.domain = ''; PX.saveErr = '';
      pxRender();
    };
    pxRender();
  }
}
function pxCandidates(nd) {
  if (nd.charAt(0) === '@') return [nd.slice(1)];
  const q = pxD().questions[nd];
  return [...new Set([...pxCandidates(q.yes), ...pxCandidates(q.no)])];
}
function pxShown() { return PX.sel || PX.result; }   // whose capabilities and courses the page shows
function pxRender() { pxRenderQ(); pxRenderCareers(); pxRenderCaps(); pxRenderCourses(); pxRenderPlan(); pxRenderOut(); }

// ── step 1: questions ──
function pxRenderQ() {
  const host = px$('#px-qstrip');
  if (!host) return;
  const D = pxD();
  const done = PX.path.map((p, i) => `<button class="px-qp" data-edit="${i}"><span class="px-qs">Q${i + 1}<span class="px-ans ${p.yes ? 'y' : 'n'}">${p.yes ? 'Yes' : 'No'}</span></span><span class="px-qt">${pxE(D.questions[p.q].text)}</span><span class="px-chg">Change</span></button>`).join('');
  let cur;
  if (PX.result) {
    const status = PX.saving ? 'Saving…'
      : PX.saveErr ? `<span class="px-err">${pxE(PX.saveErr)}</span> <button class="px-link" id="px-retry">Try again</button>`
      : PX.saveOff ? 'Change any answer to the left, or start over.'
      : `Saved${PX.savedAt ? ' ' + pxE(pxWhen(PX.savedAt)) : ''} · change any answer to the left, or start over.`;
    const openField = !PX.domain && PX.path.some(p => !p.yes && D.questions[p.q].askOnYes);   // said No to having a field yet
    cur = `<div class="px-qp cur"><span class="px-qs">A career that fits your answers</span><div class="px-q">${pxE(D.roles[PX.result].name)}${PX.domain ? ` <span class="px-field">· ${pxE(PX.domain)}</span>` : openField ? ` <span class="px-field">· your field is still to be found</span>` : ''}</div><span class="px-saved">${status}</span></div>`;
  } else if (PX.ask) {
    cur = `<div class="px-qp cur"><span class="px-qs">Your field</span><div class="px-q">${pxE(PX.ask.prompt)}</div>
      <form class="px-askf" id="px-askf" novalidate><input id="px-askin" type="text" maxlength="60" placeholder="${pxE(PX.ask.hint)}" aria-label="${pxE(PX.ask.prompt)}" value="${pxE(PX.domain)}"><button class="px-btnp" type="submit">Continue →</button></form>
      <span class="px-err" id="px-askerr" hidden>Type your field first.</span></div>`;
  } else {
    const q = D.questions[PX.node];
    cur = `<div class="px-qp cur"><span class="px-qs">Q${PX.path.length + 1} · ${pxE(q.step)}</span><div class="px-q">${pxE(q.text)}</div>
      <div class="px-yn"><button class="px-yt" data-a="1"><b>Yes</b><span>That sounds like me</span></button><button class="px-yt" data-a="0"><b>No</b><span>Not really</span></button></div></div>`;
  }
  host.innerHTML = done + cur;
  host.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => pxAnswer(b.dataset.a === '1'); });
  const f = px$('#px-askf');
  if (f) {
    const inp = px$('#px-askin');
    inp.focus();
    inp.oninput = () => { px$('#px-askerr').hidden = true; };
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const v = inp.value.trim();
      if (!v) { px$('#px-askerr').hidden = false; return; }
      PX.domain = v; const r = PX.ask.role; PX.ask = null; pxFinish(r);
    };
  }
  const rs = px$('#px-retry');
  if (rs) rs.onclick = () => pxFinish(PX.result);
  host.querySelectorAll('[data-edit]').forEach(b => {
    b.onclick = () => {
      const i = +b.dataset.edit;
      PX.node = PX.path[i].q; PX.path = PX.path.slice(0, i);
      PX.result = PX.sel = PX.ask = null; PX.domain = ''; PX.saveErr = '';
      pxRender();
    };
  });
}
function pxAnswer(yes) {
  if (!PX || !PX.loaded || PX.result || PX.ask || !px$('#px-qstrip')) return;
  const q = pxD().questions[PX.node];
  PX.path.push({ q: PX.node, yes });
  const next = yes ? q.yes : q.no;
  if (yes && q.askOnYes) { PX.ask = Object.assign({ role: next.slice(1) }, q.askOnYes); pxRender(); return; }
  if (next.charAt(0) !== '@') { PX.node = next; pxRender(); return; }
  pxFinish(next.slice(1));
}
document.addEventListener('keydown', (ev) => {
  if (location.hash !== '#pathways' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
  if (/^[yY]$/.test(ev.key)) pxAnswer(true);
  if (/^[nN]$/.test(ev.key)) pxAnswer(false);
});

// ── step 2: careers (narrow live; click to explore) ──
// a small folded list on a card; key keeps it open across redraws
function pxFold(key, label, items, info, dom) {
  return (items || []).length ? `<details class="px-fold" data-k="${pxE(key)}"${PX.jobs.has(key) ? ' open' : ''}><summary>${pxE(label)}</summary><ul>${items.map(t =>
    `<li>${pxE(t)}${info && info[t] ? `<small>${pxE(info[t])}</small>` : ''}${dom && dom[t] ? `<span class="px-dom"><b>${pxE(dom[t][0])}</b> · ${pxE(dom[t][1])}</span>` : ''}</li>`).join('')}</ul></details>` : '';
}
// the list opens on its own, without selecting the card it sits in
function pxWireFolds(scope) {
  scope.querySelectorAll('.px-fold').forEach(d => {
    d.onclick = ev => ev.stopPropagation(); d.onkeydown = ev => ev.stopPropagation();
    d.ontoggle = () => { if (d.open) PX.jobs.add(d.dataset.k); else PX.jobs.delete(d.dataset.k); };
  });
}
function pxRenderCareers() {
  const host = px$('#px-careers');
  if (!host) return;
  const D = pxD();
  const inPlay = PX.result ? [PX.result] : pxCandidates(PX.node);
  px$('#px-careers-t').textContent = PX.result ? 'Where your answers point' : 'Careers still in play';
  const areas = [...new Set(PX_ROLES.map(r => D.roles[r].area))];
  host.innerHTML = areas.map(area => `<div class="px-area"><div class="px-area-h">${pxE(area)}</div>${PX_ROLES.filter(r => D.roles[r].area === area).map(r => {
    const you = r === PX.result, sel = r === PX.sel;
    const badge = you ? '<span class="px-pill you">✓ Good fit</span>' : sel ? '<span class="px-pill look">Exploring</span>' : '';
    return `<div class="px-card px-career${you ? ' you' : ''}${sel ? ' sel' : ''}${!you && !sel && !inPlay.includes(r) ? ' out' : ''}" data-role="${r}" role="button" tabindex="0">${badge ? `<div class="px-top">${badge}</div>` : ''}<div class="px-title">${pxE(D.roles[r].name)}</div><div class="px-desc">${pxE(D.roles[r].broad)}</div>${pxFold(r, 'Job titles', D.roles[r].titles)}</div>`;
  }).join('')}</div>`).join('');
  pxWireFolds(host);
  host.querySelectorAll('[data-role]').forEach(c => {
    const go = () => { const r = c.dataset.role; PX.sel = (r === PX.result || r === PX.sel) ? null : r; pxRender(); };
    c.onclick = go;
    c.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } };
  });
}

// ── step 3: capabilities (titles and descriptions are the official wording) ──
function pxRenderCaps() {
  const el = px$('#px-caps');
  if (!el) return;
  const D = pxD(), r = pxShown();
  if (!r) { el.innerHTML = `<div class="px-h"><h2><span class="px-lbl">Step 3</span>Capabilities this career relies on most</h2></div><div class="px-wait">Finish the questions, or click a career above, to see the capabilities it relies on.</div>`; return; }
  const cap = D.roles[r].capabilities;
  const card = (n, g, small) => {
    const c = D.capabilities[n - 1];
    return `<div class="px-card px-cap${small ? ' small' : ''}"><div class="px-top">${PX_PILL[g]}</div><div class="px-title">${pxE(D.core.find(k => k.id === c.core).name)}</div><div class="px-desc">${pxE(c.text)}</div>${pxFold('cap' + n, 'Required Data and AI Skills', c.skills, D.skillInfo, D.skillDomain)}</div>`;
  };
  const more = [...cap.core.map(n => card(n, 'core', true)), ...cap.recommended.map(n => card(n, 'recommended', true))];
  el.innerHTML = `<div class="px-h"><h2><span class="px-lbl">Step 3</span>Capabilities ${pxE(D.roles[r].name)} relies on most</h2></div>
    <div class="px-grid">${cap.signature.map(n => card(n, 'signature')).join('')}</div>
    ${more.length ? `<details class="px-seeall"><summary>More capabilities <span class="n">· ${more.length}</span></summary><div class="px-grid">${more.join('')}</div></details>` : ''}`;
  pxWireFolds(el);
}

// ── step 4: courses ──
// the newest published offering of a course: the course page to open (Course Finder's data)
function pxOffering(code) {
  return (catalogCourses || []).filter(c => String(c.courseBaseId) === String(code))
    .sort((a, b) => semesterSortKey(b.semester) - semesterSortKey(a.semester))[0] || null;
}
function pxRenderCourses() {
  const el = px$('#px-crs');
  if (!el) return;
  const D = pxD(), r = pxShown();
  if (!r) { el.innerHTML = `<div class="px-h"><h2><span class="px-lbl">Step 4</span>Courses that build these capabilities</h2></div><div class="px-wait">Your courses appear here once a career is chosen.</div>`; return; }
  const R = D.roles[r], all = [...R.capabilities.signature, ...R.capabilities.core, ...R.capabilities.recommended];
  const courseOf = code => D.courses.find(c => c.code === code);
  const byLevel = (a, b) => PX_LVL[a.level] - PX_LVL[b.level] || a.code.localeCompare(b.code);
  const card = (x, g, small) => {
    const clos = x.clos ? x.clos.filter(o => o.caps.some(n => all.includes(n))) : [];
    const pv = D.da200.preview[x.code] || { high: [], medium: [], low: [] };
    const pvs = [...pv.high.map(l => ['●', l]), ...pv.medium.map(l => ['◐', l]), ...pv.low.map(l => ['○', l])];
    const off = pxOffering(x.code);
    const has = clos.length || pvs.length || off;
    const on = PX.plan.has(x.code);
    return `<details class="px-card px-course${small ? ' small' : ''}${on ? ' picked' : ''}"${has ? '' : ' data-static'}><summary>
        <div>${PX_PILL[g]}</div>
        <div class="px-title"><b>${pxE(x.code)}</b>${pxE(x.title)}<small>${pxE(x.level)} · ${pxE(x.offered)}</small></div>
        ${x.clos ? '' : '<span class="px-tbd">Learning outcomes to be confirmed</span>'}
        ${PX.saveOff === 'preview' ? '' : `<button type="button" class="px-add${on ? ' on' : ''}" data-add="${pxE(x.code)}" aria-pressed="${on}"><i>${on ? '✓' : ''}</i>${on ? 'In my pathway' : 'Add to my pathway'}</button>`}
        ${has ? '<span class="px-open"></span>' : ''}</summary>
      ${has ? `<div class="px-more">${clos.length ? `<div class="px-lo-h">In this course you’ll learn to</div><ul class="px-lo">${clos.map(o => `<li>${pxE(o.text.charAt(0).toLowerCase() + o.text.slice(1))}</li>`).join('')}</ul>` : ''}
        ${pvs.length ? `<div class="px-lo-h" style="margin-top:6px">Previewed in these DA200 lessons</div><ul class="px-pv">${pvs.map(([i, l]) => `<li><i>${i}</i><span class="px-pl">${pxE(l)}</span>${pxE(D.da200.titles[l] || '')}</li>`).join('')}</ul>` : ''}
        ${off ? `<button type="button" class="px-link px-crs-link" data-course="${pxE(off.id)}">Open the course page (${pxE(off.semester)}) →</button>` : ''}</div>` : ''}</details>`;
  };
  const more = [...R.courses.core.map(courseOf).sort(byLevel).map(x => card(x, 'core', true)), ...R.courses.recommended.map(courseOf).sort(byLevel).map(x => card(x, 'recommended', true))];
  el.innerHTML = `<div class="px-h"><h2><span class="px-lbl">Step 4</span>Courses that build these capabilities</h2><span class="px-sub">See details for what each course teaches</span></div>
    <div class="px-grid">${R.courses.signature.map(courseOf).sort(byLevel).map(x => card(x, 'signature')).join('')}</div>
    ${more.length ? `<details class="px-seeall"${PX.moreOpen ? ' open' : ''}><summary>More courses <span class="n">· ${more.length}</span></summary><div class="px-grid">${more.join('')}</div></details>` : ''}`;
  const sa = el.querySelector('.px-seeall');
  if (sa) sa.ontoggle = () => { PX.moreOpen = sa.open; };
  el.querySelectorAll('[data-add]').forEach(b => { b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); pxToggle(b.dataset.add); }; });
  el.querySelectorAll('[data-course]').forEach(b => { b.onclick = ev => { ev.preventDefault(); goToCourse(b.dataset.course); }; });
}

// ── step 5: my learning pathway (the course map, as on the Learning Pathway slides) ──
// add / remove a course (year omitted), or move it to a year
function pxToggle(code, year) {
  if (PX.saveOff) return;
  if (year == null) { if (PX.plan.has(code)) PX.plan.delete(code); else PX.plan.set(code, pxYearOf(code)); }
  else PX.plan.set(code, year);
  pxRenderCourses(); pxRenderPlan(); pxRenderOut(); pxQueuePlan();
}
function pxPlanSt() { const st = px$('#px-plan-st'); if (st) st.textContent = PX.planSt || ''; }
function pxRenderPlan() {
  const el = px$('#px-plan');
  if (!el) return;
  const D = pxD(), r = pxShown();
  const head = `<div class="px-h"><h2><span class="px-lbl">Step 5</span>My Data and AI learning pathway</h2><span class="px-sub">Courses you add in Step 4 light up here</span></div>`;
  // the pathway is the student's own plan: Start over clears the questions, not this map.
  if (!r && !PX.plan.size) { el.innerHTML = head + `<div class="px-wait">Your course map appears here once a career is chosen.</div>`; return; }
  const R = r ? D.roles[r] : null;
  const grade = c => !R ? '' : R.courses.signature.includes(c) ? 'sig' : R.courses.core.includes(c) ? 'core' : R.courses.recommended.includes(c) ? 'rec' : '';
  const NM = Object.fromEntries(D.courses.map(c => [c.code, c.title]));
  const yr = c => PX.plan.get(c) || pxYearOf(c);
  const W = 2000, COLX = { 2: [0, 667], 3: [667, 1334], 4: [1334, W] }, RR = 84, hw = RR * Math.sqrt(3) / 2, GAP = 8, PER = 3, VSTEP = 1.5 * RR + GAP + 22;
  // every course sits in a cell (band × year); a moved course leaves a dashed trace in its numbered year
  const cellBand = (c, y) => pxBandOf(c) === 2 ? 2 : (y === 2 ? 0 : 1);
  const cells = {}, put = (b, y, item) => (cells[b + ':' + y] = cells[b + ':' + y] || []).push(item);
  for (const c of D.courses.map(x => x.code)) {
    const y = yr(c); put(cellBand(c, y), y, c);
    if (PX.plan.has(c) && y !== pxYearOf(c)) put(cellBand(c, pxYearOf(c)), pxYearOf(c), 'G:' + c);
  }
  const rowsIn = top => Math.max(1, ...[2, 3, 4].map(y => Math.ceil((cells[(top ? (y === 2 ? 0 : 1) : 2) + ':' + y] || []).length / PER)));
  const hA = (rowsIn(true) - 1) * VSTEP + 2 * RR + 36, hX = (rowsIn(false) - 1) * VSTEP + 2 * RR + 36;
  const A0 = 128, A1 = A0 + hA, XB = A1 + 14, X0 = XB + 56, X1 = X0 + hX, H = X1 + 10;
  const ROWY = { 0: [A0, A1], 1: [A0, A1], 2: [X0, X1] };
  const hexpts = (cx, cy) => [-90, -30, 30, 90, 150, 210].map(a => `${(cx + RR * Math.cos(a * Math.PI / 180)).toFixed(1)},${(cy + RR * Math.sin(a * Math.PI / 180)).toFixed(1)}`).join(' ');
  const slots = (n, [x0, x1], [y0, y1]) => {
    const step = 2 * hw + GAP, pts = [];
    for (let i = 0; i < n; i++) { const rr = Math.floor(i / PER), cc = i % PER; pts.push([cc * step + (rr % 2) * step / 2, rr * VSTEP]); }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const ox = (x0 + x1) / 2 - (Math.min(...xs) + Math.max(...xs)) / 2, oy = (y0 + y1) / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
    return pts.map(([x, y]) => [x + ox, y + oy]);
  };
  // grade badges, the same marks as Step 4: ★ Signature (gold), ● Core, ○ Recommended
  const badge = (cx, cy, k) => {
    let s = `<circle cx="${cx}" cy="${cy}" r="25" fill="#fff"/>`;
    if (k === 'rec') return s + `<circle cx="${cx}" cy="${cy}" r="18" fill="#fff" stroke="#6B6960" stroke-width="4"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="21" fill="${k === 'sig' ? '#A67C00' : '#2E7D5B'}"/>`;
    if (k === 'sig') s += `<polygon points="${Array.from({ length: 10 }, (_, i) => { const q = i % 2 ? 5.5 : 13, a = -Math.PI / 2 + i * Math.PI / 5; return `${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`; }).join(' ')}" fill="#fff"/>`;
    else s += `<circle cx="${cx}" cy="${cy}" r="8" fill="#fff"/>`;
    return s;
  };
  const out = [];
  for (const [y, [a, b]] of Object.entries(COLX)) out.push(`<rect x="${a + 6}" y="8" width="${b - a - 12}" height="52" fill="#111"/><text x="${(a + b) / 2}" y="44" class="yh">Year ${y}</text>`);
  const bar = (x0, x1, y, [n, sub, col]) => out.push(`<rect x="${x0 + 6}" y="${y}" width="${x1 - x0 - 12}" height="46" fill="${col}"/><text x="${x0 + 22}" y="${y + 32}" class="bh"><tspan font-weight="700">${n}:</tspan> ${sub}</text>`);
  bar(0, 667, 72, PX_BANDS[0]); bar(667, W, 72, PX_BANDS[1]); bar(0, W, XB, PX_BANDS[2]);
  for (const [y, [a, b]] of Object.entries(COLX)) out.push(`<rect class="col" data-y="${y}" x="${a + 6}" y="${A0 - 10}" width="${b - a - 12}" height="${(hA + 6).toFixed(0)}" fill="none" stroke="#d6d3cc" stroke-width="2"/><rect class="col" data-y="${y}" x="${a + 6}" y="${(X0 - 10).toFixed(0)}" width="${b - a - 12}" height="${(hX + 6).toFixed(0)}" fill="none" stroke="#d6d3cc" stroke-width="2"/>`);
  out.push(`<text x="${W - 24}" y="${(A1 - 10).toFixed(0)}" class="capf">+ Capstone Project</text>`);
  const top = [];
  for (const [key, items] of Object.entries(cells)) {
    const [b, y] = key.split(':').map(Number);
    // courses in their numbered year first, then traces, then courses moved in (placed next to them)
    const rk = k => k.startsWith('G:') ? 1 : (yr(k) === pxYearOf(k) ? 0 : 2);
    const ord = items.slice().sort((p, q) => rk(p) - rk(q) || p.replace('G:', '').localeCompare(q.replace('G:', '')));
    slots(ord.length, COLX[y], ROWY[b]).forEach(([cx, cy], i) => {
      let c = ord[i];
      if (c.startsWith('G:')) {
        c = c.slice(2);
        out.push(`<g class="ghost" data-g="${c}" role="button" aria-label="Move ${c} back to Year ${pxYearOf(c)}"><title>Move ${c} back to Year ${pxYearOf(c)}</title><polygon points="${hexpts(cx, cy)}" fill="#fff" fill-opacity=".01" stroke="#9a9a9a" stroke-width="3" stroke-dasharray="10 8"/><text x="${cx}" y="${cy + 7}" class="gh">${c}</text></g>`);
        return;
      }
      const on = PX.plan.has(c), g = grade(c);
      const svg = `<g data-c="${c}" class="${on ? 'on' : ''}" role="button" aria-pressed="${on}"><title>${on ? `${c}: drag to another year, or click to remove` : `Add ${c} to my pathway`}</title><g opacity="${on ? 1 : 0.32}">
        <polygon points="${hexpts(cx, cy)}" fill="#fff" stroke="${on ? '#2A2925' : '#8a8a8a'}" stroke-width="${on ? 4 : 2}"/>
        <rect x="${(cx - hw + 6).toFixed(1)}" y="${cy + 34}" width="${(2 * hw - 12).toFixed(1)}" height="14" fill="${PX_BANDS[pxBandOf(c)][2]}"/>
        <foreignObject x="${(cx - hw + 10).toFixed(1)}" y="${cy - 62}" width="${(2 * hw - 20).toFixed(1)}" height="94"><div xmlns="http://www.w3.org/1999/xhtml" class="hx"><b>${c}</b><span>${pxE(NM[c])}</span></div></foreignObject></g>
        ${on && g ? badge(cx, cy - RR + 4, g) : ''}</g>`;
      (on ? top : out).push(svg);
    });
  }
  const n = PX.plan.size;
  el.innerHTML = head + `<p class="px-phint">${PX.saveOff === 'preview' ? 'The course map of the student who is signed in.' : 'Click a faded course to add it, or a bright one to remove it. Drag a course to another year to take it then; the dashed outline marks its usual year.'}</p>
    <div class="px-map"><svg viewBox="0 0 ${W} ${H.toFixed(0)}" xmlns="http://www.w3.org/2000/svg" aria-label="Course map, Year 2 to Year 4">${out.join('')}${top.join('')}</svg></div>
    <div class="px-total"><span class="big">${n}<small>course${n === 1 ? '' : 's'}</small></span><span class="big">${n * PX_CREDITS}<small>credits</small></span>
      <span class="st" id="px-plan-st">${pxE(PX.planSt || '')}</span>
      <span class="rule">Major: 7 courses (28 credits) · Minor: 5 courses (20 credits)</span></div>`;
  if (!PX.saveOff) pxWireMap(el.querySelector('svg'), COLX);
}
function pxWireMap(svg, COLX) {
  const pt = ev => { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const yearAt = x => Number((Object.entries(COLX).find(([, [a, b]]) => x >= a && x < b) || [0])[0]);
  let drag = null;
  svg.addEventListener('pointerdown', ev => {
    const g = ev.target.closest('g[data-c].on');
    if (!g || ev.button) return;
    const p = pt(ev); drag = { g, c: g.dataset.c, x: p.x, y: p.y, moved: false };
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', ev => {
    if (!drag) return;
    const p = pt(ev), dx = p.x - drag.x, dy = p.y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 12) return;
    drag.moved = true; drag.g.classList.add('drag');
    drag.g.setAttribute('transform', `translate(${dx.toFixed(1)},${dy.toFixed(1)})`);
    const y = yearAt(p.x);
    svg.querySelectorAll('.col').forEach(rc => rc.classList.toggle('hot', Number(rc.dataset.y) === y && y !== PX.plan.get(drag.c)));
  });
  svg.addEventListener('pointerup', ev => {
    if (!drag) return;
    const d = drag; drag = null;
    const y = d.moved ? yearAt(pt(ev).x) : 0;
    // after the click event, so the redrawn map doesn't receive it; a click on a bright course removes it
    setTimeout(() => { if (!d.moved) pxToggle(d.c); else if (y && y !== PX.plan.get(d.c)) pxToggle(d.c, y); else pxRenderPlan(); }, 0);
  });
  svg.addEventListener('pointercancel', () => { if (drag) { drag = null; pxRenderPlan(); } });
  svg.addEventListener('click', ev => {
    const g = ev.target.closest('g[data-c]:not(.on)');
    if (g) { pxToggle(g.dataset.c); return; }
    const gh = ev.target.closest('g.ghost');
    if (gh) pxToggle(gh.dataset.g, pxYearOf(gh.dataset.g));   // a trace: move the course back
  });
}

// ── under the steps: to my Telos plan, and to my advisor and program chair ──
function pxSentSnapshot() {
  const D = pxD(), prog = PX_PROGRAMS.find(p => p.content);
  const r = PX.result;
  return {
    program_code: PX.code, program_name: prog.name, saved_at: PX.savedAt || null, source: 'pathfinder',
    roles: r ? [{ id: r, name: D.roles[r].name }] : [],
    career: r ? { id: r, name: D.roles[r].name, domain: PX.domain || '' } : null,
    courses: [...PX.plan].map(([c, y]) => {
      const x = D.courses.find(k => k.code === c) || {};
      return { course_id: c, title: x.title || c, year: y, offered: x.offered || '', credits: PX_CREDITS };
    }).sort((a, b) => a.year - b.year || a.course_id.localeCompare(b.course_id)),
  };
}
// Everything on screen is written before it goes anywhere.
async function pxSettle() {
  if (PX.saving) throw new Error('Your answers are still being saved');
  if (PX.planTimer || pxPlanDirty()) await pxFlushPlan();
  if (PX.saveErr) throw new Error(PX.saveErr);
  if (!PX.row) {   // a map without answers: the row the gateway needs still has to exist
    const now = new Date().toISOString();
    const rows = await TS_DB.write('POST', 'student_pathways?on_conflict=student_id,program_code',
      { student_id: STUDENT.id, program_code: PX.code, role_ids: PX.result ? [PX.result] : [], saved_at: now },
      'resolution=merge-duplicates,return=representation');
    PX.row = (rows && rows[0]) || { saved_at: now };
  }
}
async function pxSendTelos() {
  if (PX.sending) return;
  PX.sending = true; pxRenderOut();
  const now = new Date().toISOString();
  try {
    await pxSettle();
    const sent = pxSentSnapshot();
    await TS_DB.write('POST', 'student_pathways?on_conflict=student_id,program_code',
      { student_id: STUDENT.id, program_code: PX.code, role_ids: PX.result ? [PX.result] : [], sent_at: now, sent },
      'resolution=merge-duplicates,return=representation');
    PX.row = Object.assign({}, PX.row, { sent_at: now, sent });
  } catch (e) {
    PX.sending = false; pxRenderOut();
    showToast(`Could not send it to Telos: ${e.message}`);
    return;
  }
  PX.sending = false; pxRenderOut();
  // Telos is on the same site (paideia.web.app) and shares the Google sign-in, so it opens signed in
  const w = window.open(`${TELOS_STUDENT}?pathway=review`, '_blank');
  if (!w) showToast('Sent. Open Telos and go to Requirements to add the courses to your plan.');
}
async function pxShare() {
  if (PX.sharing) return;
  const note = PX.note || '';
  PX.sharing = true; pxRenderOut();
  try {
    await pxSettle();
    const r = await TS_DB.write('POST', 'rpc/taesylla_share_pathway', { p_program_code: PX.code, p_note: note });
    PX.row = Object.assign({}, PX.row, { shared_at: r.shared_at, shared_to: r.to });
    PX.shareOpen = false; PX.note = '';
    showToast(`Shared with ${r.to.length} ${r.to.length === 1 ? 'person' : 'people'}`);
  } catch (e) {
    showToast(e.status === 404 || /not a function|unknown/i.test(e.message || '')
      ? 'Sharing is not switched on yet. Please try again later.'
      : `Could not share it: ${e.message}`);
  }
  PX.sharing = false; pxRenderOut();
}
function pxRenderOut() {
  const el = px$('#px-out');
  if (!el) return;
  if (PX.saveOff) { el.innerHTML = ''; return; }
  const row = PX.row || {}, n = PX.plan.size, has = !!PX.result || n > 0;
  const changed = (at) => at && ((PX.savedAt && PX.savedAt > at) || (PX.planAt && PX.planAt > at) || pxPlanDirty());
  const sentSt = row.sent_at
    ? `<b>Sent</b> ${pxE(pxWhen(row.sent_at))}${changed(row.sent_at) ? ' · you have made changes since; send it again to update your plan' : ''}`
    : n ? 'Not sent yet.' : 'Add courses in Step 4 first.';
  const to = Array.isArray(row.shared_to) ? row.shared_to : (typeof row.shared_to === 'string' ? (() => { try { return JSON.parse(row.shared_to); } catch (e) { return []; } })() : []);
  const shareSt = row.shared_at
    ? `<b>Shared</b> ${pxE(pxWhen(row.shared_at))}${to.length ? ` with ${pxE(to.join(', '))}` : ''}${changed(row.shared_at) ? ' · you have made changes since' : ''}`
    : has ? 'Not shared yet.' : 'Answer the questions or add courses first.';
  el.innerHTML = `
    <div class="px-out-c">
      <span class="px-out-k">Telos</span>
      <span class="px-out-t">Send to my Telos plan</span>
      <span class="px-out-p">Your career and course map go to your own Telos account, where you add the courses to your
        degree plan or bring them to an advising meeting.</span>
      <span class="px-out-st">${sentSt}</span>
      <span class="px-out-acts"><button class="px-btnp" id="px-send"${!n || PX.sending ? ' disabled' : ''}>${PX.sending ? 'Sending…' : 'Send to my Telos plan'}</button></span>
    </div>
    <div class="px-out-c">
      <span class="px-out-k">Advisor and program chair</span>
      <span class="px-out-t">Share with my advisor and program chair</span>
      <span class="px-out-p">They get an email with your career and your course map, year by year, with your note
        if you add one. Replies come straight to you.</span>
      <span class="px-out-st">${shareSt}</span>
      ${PX.shareOpen ? `<textarea class="px-note" id="px-note" maxlength="1000" placeholder="Add a note for them (optional)">${pxE(PX.note || '')}</textarea>
        <span class="px-out-acts"><button class="px-btnp" id="px-share-go"${PX.sharing ? ' disabled' : ''}>${PX.sharing ? 'Sharing…' : 'Share now'}</button>
          <button class="px-btn" id="px-share-x"${PX.sharing ? ' disabled' : ''}>Cancel</button></span>`
        : `<span class="px-out-acts"><button class="px-btn" id="px-share"${!has ? ' disabled' : ''}>${row.shared_at ? 'Share again' : 'Share with my advisor and program chair'}</button></span>`}
    </div>`;
  const bind = (id, fn) => { const b = px$('#' + id); if (b) b.onclick = fn; };
  bind('px-send', pxSendTelos);
  bind('px-share', () => { PX.shareOpen = true; pxRenderOut(); const t = px$('#px-note'); if (t) t.focus(); });
  bind('px-share-x', () => { PX.shareOpen = false; pxRenderOut(); });
  bind('px-share-go', pxShare);
  const note = px$('#px-note');
  if (note) note.oninput = () => { PX.note = note.value; };
}
