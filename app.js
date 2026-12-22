'use strict';

// ===== CONFIG =====
const COLORS = ['#6366f1', '#f43f5e', '#10b981', '#f59e0b', '#0ea5e9', '#d946ef', '#000000', '#475569', '#1e3a8a', '#166534', '#b91c1c', '#4338ca', '#a21caf', '#0891b2', '#15803d', '#be185d', '#c2410c', '#4d7c0f', '#0369a1', '#6d28d9', '#ea580c', '#dc2626', '#65a30d', '#0d9488', '#7c3aed', '#db2777', '#e11d48', '#059669', '#2563eb', '#7e22ce', '#b45309', '#0284c7'];
const SIDE_COLORS = ['#1e293b', '#0f172a', '#2d3436', '#ffffff', '#f8fafc', '#16a085', '#2c3e50', '#27ae60', '#2980b9', '#8e44ad', '#e67e22', '#c0392b', '#1a1a2e', '#16213e', '#0f3460', '#533483', '#2d4059', '#ea5455', '#f07b3f', '#ffd460'];
const FONTS = ['Inter', 'Poppins', 'Montserrat', 'Playfair Display', 'Lato', 'Open Sans', 'Raleway', 'Source Sans Pro', 'Merriweather', 'Roboto', 'Nunito', 'Ubuntu', 'Work Sans'];

// own: the template brings its own header/sidebar color
const TEMPLATES = [
    { id: 1, name: 'Modern Split', tag: 'Popular' },
    { id: 2, name: 'Reverse Split', tag: 'Modern' },
    { id: 3, name: 'Classic Full Width', tag: 'Classic', own: true },
    { id: 4, name: 'Corporate Header', tag: 'Business' },
    { id: 5, name: 'Minimal Clean', tag: 'Elegant', own: true },
    { id: 6, name: 'Artistic Padded', tag: 'Creative' },
    { id: 7, name: 'Executive Balance', tag: 'Professional' },
    { id: 8, name: 'Bordered Formal', tag: 'Formal', own: true },
    { id: 9, name: 'Tech Narrow', tag: 'Tech' },
    { id: 10, name: 'Two Column', tag: 'Balanced' },
    { id: 11, name: 'Gradient Flow', tag: 'Creative', own: true },
    { id: 12, name: 'Accent Border', tag: 'Modern' },
    { id: 13, name: 'Timeline', tag: 'Modern', own: true },
    { id: 14, name: 'Infographic', tag: 'Creative', own: true },
    { id: 15, name: 'Magazine', tag: 'Editorial', own: true },
    { id: 16, name: 'Full Bleed', tag: 'Bold', own: true },
    { id: 17, name: 'Serif Pro', tag: 'Classic' },
    { id: 18, name: 'Bold Frame', tag: 'Bold' },
    { id: 19, name: 'Warm Tones', tag: 'Warm', own: true },
    { id: 20, name: 'Dynamic', tag: 'Creative', own: true },
    { id: 21, name: 'ATS Clean', tag: 'ATS-friendly', own: true },
    { id: 22, name: 'ATS Minimal', tag: 'ATS-friendly', own: true },
    { id: 23, name: 'ATS Pro', tag: 'ATS-friendly', own: true },
    { id: 24, name: 'Geometric Modern', tag: 'Creative', own: true },
    { id: 25, name: 'Dual Accent', tag: 'Creative' },
    { id: 26, name: 'Angled Edge', tag: 'Creative', own: true },
    { id: 27, name: 'Gradient Frame', tag: 'Creative', own: true },
    { id: 28, name: 'Split Tone', tag: 'Bold', own: true },
    { id: 29, name: 'Wave Header', tag: 'Creative', own: true },
    { id: 30, name: 'Accent Strip', tag: 'Modern', own: true }
];
const LANDING_TEMPLATES = [1, 5, 21, 7, 11, 13, 29, 26];

const FIELDS = { name: 'in-name', title: 'in-title', email: 'in-email', phone: 'in-phone', loc: 'in-loc', link: 'in-link', summary: 'in-sum' };
const LISTS = ['exp', 'edu', 'skill', 'lang', 'ref'];
const SECTION_META = {
    summary: { label: 'Profile Summary', icon: 'fa-user' },
    exp: { label: 'Professional Experience', icon: 'fa-briefcase' },
    edu: { label: 'Education', icon: 'fa-graduation-cap' },
    ref: { label: 'References', icon: 'fa-users' }
};
const EDITOR_LABELS = { exp: '💼 Experience', edu: '🎓 Education', skill: '⭐ Skill', lang: '🌍 Language', ref: '👥 Reference' };

const A4_WIDTH = 210 / 25.4 * 96;
const A4_HEIGHT = 297 / 25.4 * 96;

// ===== HELPERS =====
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const newId = () => Date.now() + Math.random();
const clone = value => JSON.parse(JSON.stringify(value));
const lines = text => String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
const fileSafe = text => (text || 'Resume').trim().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'Resume';

function isDark(color) {
    const n = parseInt(color.slice(1), 16);
    return ((n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114) / 1000 < 128;
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const scripts = {};
function loadScript(src) {
    return scripts[src] ||= new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => { delete scripts[src]; reject(new Error('Could not load ' + src + '. Check your connection.')); };
        document.head.appendChild(s);
    });
}

const loadedFonts = new Set(['Inter']);
function loadFont(name) {
    if (loadedFonts.has(name)) return;
    loadedFonts.add(name);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${name.replace(/ /g, '+')}:wght@400;600;700;800&display=swap`;
    // Families that lack some weights reject the request above
    link.onerror = () => { link.onerror = null; link.href = `https://fonts.googleapis.com/css2?family=${name.replace(/ /g, '+')}:wght@400;700&display=swap`; };
    document.head.appendChild(link);
}

// ===== DATA =====
function blankState() {
    return {
        exp: [], edu: [], skill: [], ref: [], lang: [], custom: [],
        tpl: 1, accent: '#6366f1', side: '#1e293b', font: 'Inter',
        showPhoto: false, photoShape: 'rounded', photoData: null,
        sectionOrder: ['summary', 'exp', 'edu', 'ref'],
        sectionVisibility: {}
    };
}

const SAMPLE = {
    personalInfo: {
        name: 'Alexandra Mitchell',
        title: 'Senior Product Manager',
        email: 'alex.mitchell@email.com',
        phone: '+1 (555) 987-6543',
        loc: 'San Francisco, California',
        link: 'linkedin.com/in/alexandra-mitchell',
        summary: 'Results-driven Product Manager with 8+ years of experience leading digital transformation initiatives in fast-paced technology environments.\n\nProven track record of launching successful products that drive revenue growth and enhance user experience.\n\nExpert in agile methodologies, data analytics, and cross-functional team leadership.'
    },
    state: {
        ...blankState(),
        exp: [
            { id: 1, t1: 'Senior Product Manager', t2: 'TechCorp Solutions', d: '2021 - Present', desc: 'Led cross-functional teams of 15+ members to deliver innovative SaaS products serving 100K+ users.\n\nIncreased customer retention by 45% through data-driven feature optimization and user research.\n\nManaged $2M annual product budget and coordinated stakeholders across 3 continents.\n\nSpearheaded adoption of agile methodologies, reducing time-to-market by 35%.' },
            { id: 2, t1: 'Product Manager', t2: 'Digital Innovations Inc', d: '2018 - 2021', desc: 'Successfully launched 5 B2B products generating $10M in annual recurring revenue.\n\nImplemented OKR framework across product organization of 40+ team members.\n\nConducted market analysis and competitive research to identify new growth opportunities.' }
        ],
        edu: [
            { id: 3, t1: 'Master of Business Administration (MBA)', t2: 'Stanford Graduate School of Business', d: '2016 - 2018', desc: 'Concentration in Technology Management and Innovation Strategy.\n\nGPA: 3.9/4.0 - Dean\'s List all semesters.' },
            { id: 4, t1: 'Bachelor of Science in Computer Science', t2: 'Massachusetts Institute of Technology', d: '2012 - 2016', desc: 'Specialization in Software Engineering and Human-Computer Interaction.\n\nGraduated Magna Cum Laude with Honors.' }
        ],
        skill: [
            { id: 5, t1: 'Product Strategy & Roadmapping', val: 95 },
            { id: 6, t1: 'Agile/Scrum Methodologies', val: 90 },
            { id: 7, t1: 'Data Analytics & A/B Testing', val: 85 },
            { id: 8, t1: 'UX/UI Design Principles', val: 80 },
            { id: 9, t1: 'Team Leadership & Management', val: 92 },
            { id: 10, t1: 'Stakeholder Communication', val: 88 }
        ],
        lang: [
            { id: 11, t1: 'English', val: 100 },
            { id: 12, t1: 'Spanish', val: 75 },
            { id: 13, t1: 'Mandarin Chinese', val: 60 }
        ]
    }
};

let state = clone(SAMPLE.state);

function getData() {
    const personalInfo = {};
    for (const [key, id] of Object.entries(FIELDS)) personalInfo[key] = $(id).value;
    return { state, personalInfo };
}

// Everything loaded from storage or a file passes through here, so nothing
// unexpected can reach the page
function normalizeData(raw) {
    if (!raw || typeof raw !== 'object' || !raw.state || !raw.personalInfo) throw new Error('This is not a ResumeFlow backup file.');
    const s = raw.state, out = blankState(), text = v => typeof v === 'string' ? v : '';
    const used = new Set();
    const id = v => {
        let n = Number(v);
        if (!Number.isFinite(n) || used.has(n)) n = newId();
        used.add(n);
        return n;
    };
    const list = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
    const percent = v => Math.min(100, Math.max(0, Math.round(Number(v)) || 0));

    for (const type of ['exp', 'edu', 'ref']) out[type] = list(s[type]).map(x => ({ id: id(x.id), t1: text(x.t1), t2: text(x.t2), d: text(x.d), desc: text(x.desc) }));
    for (const type of ['skill', 'lang']) out[type] = list(s[type]).map(x => ({ id: id(x.id), t1: text(x.t1), val: percent(x.val) }));
    out.custom = list(s.custom).map(x => ({ id: id(x.id), sectionName: text(x.sectionName).trim() || 'Custom Section', t1: text(x.t1), t2: text(x.t2), d: text(x.d), desc: text(x.desc) }));

    if (TEMPLATES.some(t => t.id === Number(s.tpl))) out.tpl = Number(s.tpl);
    if (/^#[0-9a-f]{6}$/i.test(s.accent)) out.accent = s.accent;
    if (/^#[0-9a-f]{6}$/i.test(s.side)) out.side = s.side;
    if (FONTS.includes(s.font)) out.font = s.font;
    out.showPhoto = s.showPhoto === true;
    if (['rounded', 'circle', 'square'].includes(s.photoShape)) out.photoShape = s.photoShape;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(s.photoData || '')) out.photoData = s.photoData;

    const valid = [...Object.keys(SECTION_META), ...out.custom.map(x => 'custom:' + x.sectionName)];
    const order = Array.isArray(s.sectionOrder) ? s.sectionOrder.filter(x => valid.includes(x)) : [];
    out.sectionOrder = [...new Set([...order, ...valid])];
    for (const key of [...valid, 'skill', 'lang']) if (s.sectionVisibility?.[key] === false) out.sectionVisibility[key] = false;

    const personalInfo = {};
    for (const key of Object.keys(FIELDS)) personalInfo[key] = text(raw.personalInfo[key]);
    return { state: out, personalInfo };
}

function applyData(data) {
    const next = normalizeData(clone(data));
    state = next.state;
    for (const [key, id] of Object.entries(FIELDS)) $(id).value = next.personalInfo[key];
    refreshAll();
}

function refreshAll() {
    $('font-select').value = state.font;
    $('toggle-photo').checked = state.showPhoto;
    $('photo-controls').style.display = state.showPhoto ? 'block' : 'none';
    $('photo-shape').value = state.photoShape;
    updateDesignControls();
    updateEditor();
    updateSectionOrder();
    updateProgress();
    updateCharCounter();
    render();
}

// Call after any edit
function changed() {
    render();
    updateProgress();
    autoSave();
}

// ===== STORAGE: one browser entry per resume =====
const DOC_PREFIX = 'resumeflow:doc:';
const CURRENT_KEY = 'resumeflow:current';
let currentDoc = null; // { id, label }
let saveTimer = null;

const store = {
    all() {
        const docs = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key.startsWith(DOC_PREFIX)) continue;
                const doc = this.get(key.slice(DOC_PREFIX.length));
                if (doc) docs.push(doc);
            }
        } catch { /* storage unavailable */ }
        return docs.sort((a, b) => b.updated - a.updated);
    },
    get(id) {
        try {
            const doc = JSON.parse(localStorage.getItem(DOC_PREFIX + id));
            return doc && { ...doc, id, data: normalizeData(doc.data) };
        } catch { return null; }
    },
    put(id, label, data) {
        localStorage.setItem(DOC_PREFIX + id, JSON.stringify({ label, updated: Date.now(), data }));
    }
};

const docTitle = doc => doc.label || [doc.data.personalInfo.name, doc.data.personalInfo.title].filter(Boolean).join(' – ') || 'Untitled resume';

function updateSaveStatus(message, isError = false) {
    const el = $('autosave-status');
    el.innerHTML = `<i class="fas fa-${isError ? 'exclamation-circle' : 'check-circle'}"></i> ${esc(message)}`;
    el.style.color = isError ? '#dc2626' : '#047857';
}

function autoSave() {
    clearTimeout(saveTimer);
    updateSaveStatus('Saving…');
    saveTimer = setTimeout(saveNow, 600);
}

function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    currentDoc ||= { id: crypto.randomUUID?.() || String(newId()), label: '' };
    try {
        store.put(currentDoc.id, currentDoc.label, getData());
        localStorage.setItem(CURRENT_KEY, currentDoc.id);
        updateSaveStatus('Saved in this browser');
        updateContinueButton();
        return true;
    } catch (e) {
        console.error('Save failed:', e);
        updateSaveStatus('Not saved: browser storage is full or blocked. Use Backup.', true);
        return false;
    }
}

function flushSave() {
    if (saveTimer) saveNow();
}

function saveCV() {
    if (saveNow()) showToast('Resume saved in this browser', 'success');
    else showToast('Could not save. Use Backup to keep a copy.', 'error');
}

function clearHistory() {
    undoStack = [];
    redoStack = [];
    updateUndoRedoButtons();
}

// Start a separate resume, leaving saved ones alone
function openNew(data, design) {
    flushSave();
    currentDoc = null;
    clearHistory();
    applyData(design ? { ...data, state: { ...data.state, ...design } } : data);
    saveNow();
}

function openDoc(id) {
    flushSave();
    const doc = store.get(id);
    if (!doc) return showToast('That resume could not be opened', 'error');
    currentDoc = { id, label: doc.label || '' };
    try { localStorage.setItem(CURRENT_KEY, id); } catch { /* storage unavailable */ }
    clearHistory();
    applyData(doc.data);
    updateSaveStatus('Saved in this browser');
}

function updateContinueButton() {
    $('hero-start-label').textContent = currentDoc ? 'Continue My Resume' : 'Start Building Free';
}

// ----- My resumes dialog -----
function showResumes() {
    flushSave();
    const docs = store.all();
    $('resume-list').innerHTML = docs.map(doc => `
        <li class="resume-row" data-id="${esc(doc.id)}">
            <div>
                <strong>${esc(docTitle(doc))}</strong>${doc.id === currentDoc?.id ? ' <span class="pill">Open</span>' : ''}
                <small>Edited ${esc(new Date(doc.updated).toLocaleString())}</small>
            </div>
            <div class="row-actions">
                <button type="button" data-act="open">Open</button>
                <button type="button" data-act="copy">Duplicate</button>
                <button type="button" data-act="rename">Rename</button>
                <button type="button" data-act="delete" class="danger">Delete</button>
            </div>
        </li>`).join('') || '<li class="muted">No saved resumes yet.</li>';
    if (!$('resumes-dialog').open) $('resumes-dialog').showModal();
}

function onResumeListClick(e) {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    const id = e.target.closest('.resume-row').dataset.id;
    const doc = store.get(id);
    if (!doc) return showResumes();

    if (act === 'open') {
        openDoc(id);
        return $('resumes-dialog').close();
    }
    try {
        if (act === 'copy') {
            store.put(crypto.randomUUID?.() || String(newId()), docTitle(doc) + ' (copy)', doc.data);
        } else if (act === 'rename') {
            const label = prompt('Name this resume:', docTitle(doc));
            if (!label?.trim()) return;
            store.put(id, label.trim(), doc.data);
            if (currentDoc?.id === id) currentDoc.label = label.trim();
        } else if (act === 'delete') {
            if (!confirm(`Delete "${docTitle(doc)}"? This cannot be undone.`)) return;
            localStorage.removeItem(DOC_PREFIX + id);
            if (currentDoc?.id === id) {
                currentDoc = null;
                localStorage.removeItem(CURRENT_KEY);
                const next = store.all()[0];
                if (next) openDoc(next.id);
                else {
                    clearHistory();
                    applyData({ state: blankState(), personalInfo: {} });
                    updateSaveStatus('Not saved yet');
                }
                updateContinueButton();
            }
        }
    } catch {
        showToast('Browser storage is full', 'error');
    }
    showResumes();
}

// ----- Backup files -----
function exportJSON() {
    const data = { ...getData(), version: '4.0', timestamp: new Date().toISOString() };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        `Resume_Backup_${fileSafe(data.personalInfo.name)}_${data.timestamp.split('T')[0]}.json`);
    showToast('Backup downloaded', 'success');
}

async function handleJSONImport(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
        openNew(normalizeData(JSON.parse(await file.text())));
        showToast('Backup restored as a new resume', 'success');
    } catch (e) {
        showToast(e instanceof SyntaxError ? 'That file is not a valid backup' : e.message, 'error', 5000);
    }
}

// ===== UNDO / REDO =====
let undoStack = [];
let redoStack = [];

function saveStateForUndo() {
    undoStack.push(clone(getData()));
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
    updateUndoRedoButtons();
}

function stepHistory(from, to, label) {
    if (!from.length) return;
    to.push(clone(getData()));
    applyData(from.pop());
    autoSave();
    updateUndoRedoButtons();
    showToast(label, 'info', 1500);
}
const undo = () => stepHistory(undoStack, redoStack, 'Undone');
const redo = () => stepHistory(redoStack, undoStack, 'Redone');

function updateUndoRedoButtons() {
    $('undo-btn').disabled = !undoStack.length;
    $('redo-btn').disabled = !redoStack.length;
}

// ===== PAGE BUILDING =====
const isATS = tpl => tpl >= 21 && tpl <= 23;
const visible = (d, id) => d.state.sectionVisibility[id] !== false;

function flowSection(title, icon, items, { bodyClass = '', bodyStyle = '', side = false } = {}) {
    if (!items.length) return '';
    const sideStyle = side ? ' style="color:inherit; border-color:rgba(148,163,184,0.35); font-size:10pt; margin-top:20px;"' : '';
    return `<div class="flow-section">
        <div class="section-h"${sideStyle}>${icon ? `<i class="fas ${icon}"></i> ` : ''}<span>${esc(title)}</span></div>
        <div class="flow-body ${bodyClass}" style="${bodyStyle}">${items.join('')}</div>
    </div>`;
}

function entryHTML(item, fallback) {
    const desc = lines(item.desc).map(l => `<p>${esc(l)}</p>`).join('');
    return `<div class="exp-item">
        <div class="exp-item-header">
            <span style="font-size:10.5pt;">${esc(item.t1 || fallback)}</span>
            ${item.d ? `<span class="exp-item-date">${esc(item.d)}</span>` : ''}
        </div>
        ${item.t2 ? `<div class="exp-item-company">${esc(item.t2)}</div>` : ''}
        ${desc ? `<div class="exp-item-desc">${desc}</div>` : ''}
    </div>`;
}

function mainSections(d, icons = true) {
    const s = d.state;
    return s.sectionOrder.filter(id => visible(d, id)).map(id => {
        const icon = icons && (SECTION_META[id]?.icon || 'fa-star');
        if (id === 'summary') return flowSection(SECTION_META.summary.label, icon, lines(d.personalInfo.summary).map(p => `<p>${esc(p)}</p>`), { bodyClass: 'profile-summary' });
        if (id === 'exp') return flowSection(SECTION_META.exp.label, icon, s.exp.map(x => entryHTML(x, 'Position Title')));
        if (id === 'edu') return flowSection(SECTION_META.edu.label, icon, s.edu.map(x => entryHTML(x, 'Degree')));
        if (id === 'ref') return flowSection(SECTION_META.ref.label, icon, s.ref.map(x => entryHTML(x, 'Name')));
        const name = id.slice('custom:'.length);
        return flowSection(name, icon, s.custom.filter(x => x.sectionName === name).map(x => entryHTML(x, '')));
    });
}

function sideContent(d) {
    const s = d.state, p = d.personalInfo;
    const contact = [['fa-envelope', p.email], ['fa-phone', p.phone], ['fa-map-marker-alt', p.loc], ['fa-link', p.link]]
        .filter(([, v]) => v).map(([icon, v]) => `<div class="contact-item"><i class="fas ${icon}"></i><span>${esc(v)}</span></div>`);
    const skills = s.skill.map(x => `<div class="skill-item">
        <div class="skill-label"><span>${esc(x.t1 || 'Skill')}</span><span style="opacity:0.7;">${x.val}%</span></div>
        <div class="skill-bar"><div class="skill-progress" style="width:${x.val}%"></div></div>
    </div>`);
    const langs = s.lang.map(x => {
        const level = Math.round(x.val / 20);
        return `<div class="lang-item"><span>${esc(x.t1 || 'Language')}</span><span class="lang-dots">${'●'.repeat(level)}${'○'.repeat(5 - level)}</span></div>`;
    });
    const radius = { circle: '50%', square: '0', rounded: '12px' }[s.photoShape];
    return `
        ${s.showPhoto && s.photoData ? `<img class="cv-photo" src="${esc(s.photoData)}" alt="" style="border-radius:${radius};">` : ''}
        <div class="name">${esc(p.name || 'Your Name')}</div>
        <div class="title">${esc(p.title || 'Job Title')}</div>
        ${flowSection('Contact', 'fa-address-card', contact, { side: true })}
        ${visible(d, 'skill') ? flowSection('Skills', 'fa-star', skills, { side: true }) : ''}
        ${visible(d, 'lang') ? flowSection('Languages', 'fa-language', langs, { side: true }) : ''}`;
}

// Returns the page and the columns its content flows through
function createPage(d, number) {
    const { tpl, font } = d.state, p = d.personalInfo, first = number === 1;
    const page = document.createElement('div');
    page.className = 'cv-page';
    page.innerHTML = `<div class="page-indicator">Page ${number}</div>`;
    const body = document.createElement('div');
    body.style.fontFamily = `'${font}', sans-serif`;
    page.appendChild(body);

    if (isATS(tpl)) {
        body.className = `ats-template ats-${tpl}`;
        if (first) {
            const pill = x => `<span class="ats-pill">${esc(x.t1)}</span>`;
            const pills = { bodyClass: 'ats-pills' };
            body.innerHTML = `
                <div class="name">${esc(p.name || 'Your Name')}</div>
                <div class="title">${esc(p.title || 'Job Title')}</div>
                <div class="contact-info">${[p.email, p.phone, p.loc, p.link].filter(Boolean).map(esc).join(' | ')}</div>
                ${mainSections(d, false).join('')}
                ${visible(d, 'skill') ? flowSection('Skills', '', d.state.skill.filter(x => x.t1).map(pill), pills) : ''}
                ${visible(d, 'lang') ? flowSection('Languages', '', d.state.lang.filter(x => x.t1).map(pill), pills) : ''}`;
        }
        return { page, columns: [body] };
    }

    body.className = `cv-grid tpl-${tpl}${first ? '' : ' continued'}`;
    body.innerHTML = first
        ? `<div class="side">${sideContent(d)}</div><div class="main">${mainSections(d).join('')}</div>`
        : `<div class="side"><div class="continued-name">${esc(p.name || 'Your Name')}</div></div><div class="main"></div>`;
    return { page, columns: [...body.children] };
}

// ===== PAGINATION =====
// Takes whatever does not fit out of a column and returns it for the next page.
// Entries stay whole; one is split between paragraphs only if it can't fit a page.
function takeOverflow(column, page) {
    const pageRect = page.getBoundingClientRect();
    const scale = pageRect.height / A4_HEIGHT; // the preview may be zoomed
    let inset = 0;
    for (let el = column; el !== page; el = el.parentElement) {
        const cs = getComputedStyle(el);
        inset += parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.marginBottom);
    }
    const limit = pageRect.bottom - Math.max(inset, 28) * scale;
    const over = el => el.getBoundingClientRect().bottom > limit + 0.5;

    const sections = [...column.querySelectorAll(':scope > .flow-section')];
    const at = sections.findIndex(s => over(s.lastElementChild));
    if (at < 0) return [];
    const rest = sections.slice(at + 1);
    const section = sections[at];
    const items = [...section.lastElementChild.children];
    const cut = items.findIndex(over);
    let moved = cut < 0 ? [] : items.slice(cut);

    if (cut === 0) {
        const startsHigh = section.getBoundingClientRect().top - pageRect.top < pageRect.height * 0.35;
        const paragraphs = [...items[0].querySelectorAll('.exp-item-desc > p')];
        const split = paragraphs.findIndex(over);
        const room = pageRect.height * 0.8 > items[0].getBoundingClientRect().height;
        if (at > 0 && room || !startsHigh) {
            rest.unshift(section);
            moved = [];
        } else if (split > 0) {
            const tail = document.createElement('div');
            tail.className = 'exp-item';
            tail.innerHTML = '<div class="exp-item-desc"></div>';
            tail.firstElementChild.append(...paragraphs.slice(split));
            moved = [tail, ...items.slice(1)];
        } else {
            moved = items.slice(1);
        }
    }
    if (moved.length) {
        const next = section.cloneNode(false);
        const heading = section.firstElementChild.cloneNode(true);
        const label = heading.querySelector('span');
        if (!label.textContent.endsWith('(continued)')) label.textContent += ' (continued)';
        const body = section.lastElementChild.cloneNode(false);
        body.append(...moved);
        next.append(heading, body);
        rest.unshift(next);
    }
    rest.forEach(s => s.remove());
    return rest;
}

function render() {
    const root = document.documentElement.style;
    root.setProperty('--primary', state.accent);
    root.setProperty('--side-bg', state.side);
    root.setProperty('--side-text', isDark(state.side) ? '#ffffff' : '#1e293b');
    loadFont(state.font);

    const d = getData();
    const container = $('cv-pages-container');
    let current = createPage(d, 1);
    container.replaceChildren(current.page);
    if (!current.page.offsetHeight) return; // hidden: laid out when shown

    for (let number = 2; number <= 30; number++) {
        const overflow = current.columns.map(c => takeOverflow(c, current.page));
        if (!overflow.some(o => o.length)) break;
        current = createPage(d, number);
        current.columns.forEach((c, i) => c.append(...overflow[i]));
        container.appendChild(current.page);
    }
}

// ===== DESIGN CONTROLS =====
function buildDesignControls() {
    for (const [gridId, key, list, label] of [['accent-colors', 'accent', COLORS, 'Accent'], ['side-colors', 'side', SIDE_COLORS, 'Sidebar']]) {
        $(gridId).replaceChildren(...list.map(color => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'swatch';
            b.style.background = color;
            b.dataset.color = color;
            b.setAttribute('aria-label', `${label} color ${color}`);
            b.onclick = () => {
                saveStateForUndo();
                state[key] = color;
                updateDesignControls();
                changed();
            };
            return b;
        }));
    }
    $('font-select').innerHTML = FONTS.map(f => `<option>${f}</option>`).join('');
}

function updateDesignControls() {
    for (const [gridId, key] of [['accent-colors', 'accent'], ['side-colors', 'side']]) {
        for (const b of $(gridId).children) {
            b.classList.toggle('active', b.dataset.color === state[key]);
            b.setAttribute('aria-pressed', b.dataset.color === state[key]);
        }
    }
    const tpl = TEMPLATES.find(t => t.id === state.tpl);
    $('tpl-name').textContent = tpl.name;
    $('side-color-control').hidden = !!tpl.own;
    $('side-color-note').hidden = !tpl.own;
}

function changeFont() {
    saveStateForUndo();
    state.font = $('font-select').value;
    changed();
}

async function uploadPhoto(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
        // Shrink it: photos straight from a phone would fill the browser's storage
        const image = await createImageBitmap(file);
        const size = Math.min(image.width, image.height), out = Math.min(size, 440);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = out;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, out, out);
        ctx.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, out, out);
        saveStateForUndo();
        state.photoData = canvas.toDataURL('image/jpeg', 0.88);
        changed();
    } catch {
        showToast('That image could not be read. Try a JPG or PNG.', 'error');
    }
}

function togglePhoto() {
    state.showPhoto = $('toggle-photo').checked;
    $('photo-controls').style.display = state.showPhoto ? 'block' : 'none';
    changed();
}

function changePhotoShape() {
    state.photoShape = $('photo-shape').value;
    changed();
}

// ===== TEMPLATE GALLERY =====
const fitThumb = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
        if (target.firstElementChild) target.firstElementChild.style.transform = `scale(${contentRect.width / A4_WIDTH})`;
    }
});

function fillGallery(grid, ids, data, onPick) {
    grid.replaceChildren(...ids.map(id => {
        const tpl = TEMPLATES.find(t => t.id === id);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'template-card';
        card.dataset.tpl = id;
        card.innerHTML = `<span class="template-preview" aria-hidden="true"></span>
            <span class="template-info"><span class="template-name">${esc(tpl.name)}</span><span class="template-tag">${esc(tpl.tag)}</span></span>`;
        card.onclick = () => onPick(id);

        const { page } = createPage({ ...data, state: { ...data.state, tpl: id } }, 1);
        page.className = 'template-thumb';
        page.querySelector('.page-indicator').remove();
        page.style.setProperty('--primary', data.state.accent);
        page.style.setProperty('--side-bg', data.state.side);
        page.style.setProperty('--side-text', isDark(data.state.side) ? '#ffffff' : '#1e293b');
        const preview = card.firstElementChild;
        preview.appendChild(page);
        fitThumb.observe(preview);
        return card;
    }));
}

function showTemplatePicker() {
    const building = document.body.classList.contains('builder-mode');
    fillGallery($('picker-grid'), TEMPLATES.map(t => t.id), building ? clone(getData()) : SAMPLE, id => {
        $('picker-dialog').close();
        if (building) pickTemplate(id);
        else startBuilder(id);
    });
    if (building) $('picker-grid').querySelector(`[data-tpl="${state.tpl}"]`).setAttribute('aria-current', 'true');
    $('picker-dialog').showModal();
}

function pickTemplate(id) {
    if (id === state.tpl) return;
    saveStateForUndo();
    state.tpl = id;
    updateDesignControls();
    changed();
}

// ===== EDITOR =====
const closedGroups = new Set();

function itemEditorHTML(type, item, index, count, label) {
    const field = (key, placeholder) => `<input type="text" data-field="${key}" aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}" value="${esc(item[key])}">`;
    const rated = type === 'skill' || type === 'lang';
    const subtitle = { exp: 'Company', edu: 'Institution', ref: 'Position / Company', custom: 'Subtitle / Organization' }[type];
    const title = { exp: 'Job title', edu: 'Degree', skill: 'Skill', lang: 'Language', ref: 'Name', custom: 'Title' }[type];
    return `<div class="item-editor" data-type="${type}" data-id="${item.id}">
        <button type="button" class="delete-btn" data-act="delete" aria-label="Delete">×</button>
        <div class="item-actions">
            <button type="button" class="action-btn" data-act="copy" aria-label="Duplicate" title="Duplicate"><i class="fas fa-copy"></i></button>
            <button type="button" class="action-btn" data-act="up" aria-label="Move up" title="Move up" ${index === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button>
            <button type="button" class="action-btn" data-act="down" aria-label="Move down" title="Move down" ${index === count - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button>
        </div>
        <div class="item-type">${esc(label)}</div>
        ${field('t1', title)}
        ${rated ? `<label class="range-label">Proficiency: <span>${item.val}</span>%
            <input type="range" min="0" max="100" data-field="val" value="${item.val}"></label>`
            : `${field('t2', subtitle)}${field('d', 'Dates (e.g. 2020 - 2023)')}
            <textarea data-field="desc" rows="4" aria-label="Details" placeholder="Details, one point per line">${esc(item.desc)}</textarea>`}
        ${type === 'exp' ? '<button type="button" class="btn-outline" data-act="starter"><i class="fas fa-list"></i> Insert starter bullets</button>' : ''}
    </div>`;
}

function updateEditor() {
    const container = $('dynamic-editors');
    container.innerHTML = '';
    const addGroup = (key, heading, items, type, label) => {
        const details = document.createElement('details');
        details.className = 'section-group';
        details.open = !closedGroups.has(key);
        details.addEventListener('toggle', () => details.open ? closedGroups.delete(key) : closedGroups.add(key));
        details.innerHTML = `<summary>${esc(heading)} <span class="count">${items.length}</span></summary>
            <div class="group-content">${items.map((x, i) => itemEditorHTML(type, x, i, items.length, label)).join('')}</div>`;
        container.appendChild(details);
        return details.lastElementChild;
    };

    for (const type of LISTS) if (state[type].length) addGroup(type, EDITOR_LABELS[type], state[type], type, EDITOR_LABELS[type]);

    for (const name of new Set(state.custom.map(x => x.sectionName))) {
        const content = addGroup('custom:' + name, '✨ ' + name, state.custom.filter(x => x.sectionName === name), 'custom', name);
        const row = document.createElement('div');
        row.className = 'custom-actions';
        for (const [label, fn] of [['Add item', () => addCustomItem(name)], ['Rename section', () => renameCustomSection(name)], ['Delete section', () => deleteCustomSection(name)]]) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn-outline';
            b.textContent = label;
            b.onclick = fn;
            row.appendChild(b);
        }
        content.appendChild(row);
    }
}

function structureChanged() {
    updateEditor();
    updateSectionOrder();
    changed();
}

function focusItem(id) {
    const el = document.querySelector(`.item-editor[data-id="${id}"]`);
    if (!el) return;
    el.closest('details').open = true;
    el.scrollIntoView({ block: 'center' });
    el.querySelector('input').focus({ preventScroll: true });
}

function addItem(type) {
    saveStateForUndo();
    const id = newId();
    state[type].push(type === 'skill' || type === 'lang' ? { id, t1: '', val: 75 } : { id, t1: '', t2: '', d: '', desc: '' });
    structureChanged();
    focusItem(id);
}

function onEditorInput(e) {
    const box = e.target.closest('.item-editor'), key = e.target.dataset.field;
    if (!box || !key) return;
    const item = state[box.dataset.type].find(x => x.id === Number(box.dataset.id));
    item[key] = key === 'val' ? Number(e.target.value) : e.target.value;
    if (key === 'val') e.target.previousElementSibling.textContent = e.target.value;
    changed();
}

function onEditorClick(e) {
    const act = e.target.closest('button')?.dataset.act, box = e.target.closest('.item-editor');
    if (!act || !box) return;
    const list = state[box.dataset.type], id = Number(box.dataset.id), index = list.findIndex(x => x.id === id);

    // Custom items of several sections share one list, so move among siblings
    const siblings = list.filter(x => x.sectionName === list[index].sectionName);
    const neighbor = siblings[siblings.indexOf(list[index]) + (act === 'up' ? -1 : 1)];

    saveStateForUndo();
    if (act === 'delete') list.splice(index, 1);
    if (act === 'copy') list.splice(index + 1, 0, { ...clone(list[index]), id: newId() });
    if ((act === 'up' || act === 'down') && neighbor) {
        const other = list.indexOf(neighbor);
        [list[index], list[other]] = [list[other], list[index]];
    }
    if (act === 'starter') insertStarterBullets(list[index]);
    structureChanged();
    if (act === 'delete') showToast('Deleted. Use Undo to bring it back.', 'info');
}

// ----- Custom sections -----
function askSectionName(message, value) {
    const name = prompt(message, value)?.trim();
    if (!name) return null;
    if (state.custom.some(x => x.sectionName === name)) {
        showToast('You already have a section with that name', 'warning');
        return null;
    }
    return name;
}

function addCustomSection() {
    const name = askSectionName('Name your section:', 'Certifications');
    if (!name) return;
    saveStateForUndo();
    state.sectionOrder.push('custom:' + name);
    const id = newId();
    state.custom.push({ id, sectionName: name, t1: '', t2: '', d: '', desc: '' });
    structureChanged();
    focusItem(id);
}

function addCustomItem(name) {
    saveStateForUndo();
    const id = newId();
    state.custom.push({ id, sectionName: name, t1: '', t2: '', d: '', desc: '' });
    structureChanged();
    focusItem(id);
}

function renameCustomSection(oldName) {
    const name = askSectionName('Rename section:', oldName);
    if (!name) return;
    saveStateForUndo();
    state.custom.forEach(x => { if (x.sectionName === oldName) x.sectionName = name; });
    state.sectionOrder = state.sectionOrder.map(x => x === 'custom:' + oldName ? 'custom:' + name : x);
    if (!visible({ state }, 'custom:' + oldName)) state.sectionVisibility['custom:' + name] = false;
    delete state.sectionVisibility['custom:' + oldName];
    structureChanged();
}

function deleteCustomSection(name) {
    saveStateForUndo();
    state.custom = state.custom.filter(x => x.sectionName !== name);
    state.sectionOrder = state.sectionOrder.filter(x => x !== 'custom:' + name);
    structureChanged();
    showToast('Section deleted. Use Undo to bring it back.', 'info');
}

// ----- Section order: drag, or use the arrows (touch and keyboard) -----
function updateSectionOrder() {
    // Deleting the last item of a custom section removes the section
    state.sectionOrder = state.sectionOrder.filter(id => !id.startsWith('custom:') || state.custom.some(x => 'custom:' + x.sectionName === id));
    let dragged = null;
    $('section-order-list').replaceChildren(...state.sectionOrder.map((id, index) => {
        const label = SECTION_META[id]?.label || id.slice('custom:'.length), shown = visible({ state }, id);
        const el = document.createElement('div');
        el.className = 'section-order-item';
        el.draggable = true;
        el.innerHTML = `<i class="fas fa-grip-vertical" style="color:#94a3b8;"></i>
            <span class="${shown ? '' : 'is-hidden'}">${esc(label)}</span>
            <button type="button" class="action-btn" data-act="up" aria-label="Move ${esc(label)} up" ${index === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button>
            <button type="button" class="action-btn" data-act="down" aria-label="Move ${esc(label)} down" ${index === state.sectionOrder.length - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button>
            <button type="button" class="action-btn" data-act="toggle" aria-label="${shown ? 'Hide' : 'Show'} ${esc(label)}"><i class="fas fa-eye${shown ? '' : '-slash'}"></i></button>`;
        el.onclick = e => {
            const act = e.target.closest('button')?.dataset.act;
            if (act === 'up') moveSection(index, index - 1);
            if (act === 'down') moveSection(index, index + 1);
            if (act === 'toggle') {
                saveStateForUndo();
                if (shown) state.sectionVisibility[id] = false;
                else delete state.sectionVisibility[id];
                updateSectionOrder();
                changed();
            }
        };
        el.ondragstart = e => { dragged = index; el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', label); };
        el.ondragend = () => el.classList.remove('dragging');
        el.ondragover = e => { if (dragged !== null) { e.preventDefault(); el.classList.add('drag-over'); } };
        el.ondragleave = () => el.classList.remove('drag-over');
        el.ondrop = e => { e.preventDefault(); if (dragged !== null && dragged !== index) moveSection(dragged, index); };
        return el;
    }));
}

function moveSection(from, to) {
    saveStateForUndo();
    state.sectionOrder.splice(to, 0, state.sectionOrder.splice(from, 1)[0]);
    updateSectionOrder();
    changed();
}

function resetAll() {
    if (!confirm('Clear everything in this resume? You can still use Undo until you leave the page.')) return;
    saveStateForUndo();
    applyData({ state: blankState(), personalInfo: {} });
    autoSave();
    showToast('Resume cleared', 'info');
}

function updateProgress() {
    const p = getData().personalInfo;
    const checks = [p.name, p.title, p.email || p.phone, p.summary, ...['exp', 'edu', 'skill', 'lang'].map(t => state[t].some(x => x.t1.trim()) ? 'x' : '')];
    const percent = Math.round(checks.filter(x => x.trim()).length / checks.length * 100);
    $('progress-bar').style.width = percent + '%';
    $('progress-percentage').textContent = percent + '%';
}

function updateCharCounter() {
    const length = $('in-sum').value.length, el = $('char-counter');
    el.textContent = `${length} characters (200-500 works well)`;
    el.className = 'char-counter' + (length >= 200 && length <= 500 ? ' optimal' : length ? ' warning' : '');
}

// ===== WRITING HELP (rules and templates that run in the browser) =====
const RANGE_END = String.raw`(?:present|current|now|today|(?:19|20)\d{2})`;

const isCurrent = job => /present|current|now|today/i.test(job.d);
const latestJob = () => state.exp.find(isCurrent) || state.exp.find(x => x.t1 || x.t2);

function yearsOfExperience() {
    const now = new Date().getFullYear();
    const starts = state.exp.map(x => Number(x.d.match(/(?:19|20)\d{2}/)?.[0])).filter(y => y && y <= now);
    return starts.length ? now - Math.min(...starts) : 0;
}

function buildSummary() {
    const p = getData().personalInfo;
    const job = latestJob(), edu = state.edu.find(x => x.t1);
    const skills = state.skill.filter(x => x.t1).sort((a, b) => b.val - a.val).slice(0, 3).map(x => x.t1);
    const title = p.title || job?.t1;
    if (!title) return showToast('Add your job title first', 'warning');

    const years = yearsOfExperience();
    const list = skills.length > 1 ? skills.slice(0, -1).join(', ') + ' and ' + skills.at(-1) : skills[0];
    const parts = [`${title}${years > 0 ? ` with ${years}+ year${years > 1 ? 's' : ''} of experience` : ''}${list ? `, skilled in ${list}` : ''}.`];
    if (job?.t2) parts.push(isCurrent(job) ? `Currently ${job.t1 ? `${job.t1} ` : ''}at ${job.t2}.` : `Most recently ${job.t1 ? `${job.t1} ` : ''}at ${job.t2}.`);
    if (edu) parts.push(`Holds a ${edu.t1}${edu.t2 ? ` from ${edu.t2}` : ''}.`);
    parts.push('[Add your proudest result here, with a number if you can.]');

    saveStateForUndo();
    $('in-sum').value = parts.join('\n\n');
    updateCharCounter();
    changed();
    showToast('Summary built from your details. Edit it to sound like you.', 'success', 4000);
}

const WEAK_PHRASES = [
    [/\bresponsible for\b/i, '"Responsible for": start with what you did, such as "Managed" or "Ran".'],
    [/\b(helped|assisted) (with|to|in)\b/i, '"Helped" or "assisted": say what your part was.'],
    [/\bworked on\b/i, '"Worked on": use a stronger verb, such as "Built" or "Delivered".'],
    [/\b(hard[- ]?working|team player|detail[- ]oriented|go[- ]getter|self[- ]starter|results[- ]driven|passionate)\b/i, 'Cliché found ("results-driven", "team player" and similar): show it with an example.'],
    [/\b(i|my|me)\b/i, 'First-person words ("I", "my"): resumes usually leave these out.'],
    [/\b(very|really|various|several|many|lots of)\b/i, 'Vague words ("various", "many"): give a number.'],
    [/\[[^\]]+\]/, 'Unfilled [placeholder] text is still there.']
];

function checkWriting() {
    const p = getData().personalInfo, tips = [];
    const check = (where, text) => WEAK_PHRASES.forEach(([re, tip]) => { if (re.test(text)) tips.push([where, tip]); });
    if (!p.summary.trim()) tips.push(['Summary', 'Empty: two or three sentences are enough.']);
    else if (p.summary.length > 600) tips.push(['Summary', 'Long: aim for under 500 characters.']);
    check('Summary', p.summary);
    state.exp.forEach(x => {
        const where = x.t1 || x.t2 || 'Experience';
        if (!x.desc.trim()) return tips.push([where, 'No details: add two to four points.']);
        if (!/\d/.test(x.desc)) tips.push([where, 'No numbers: add a size, amount, percentage or time saved.']);
        if (!x.d.trim()) tips.push([where, 'No dates.']);
        check(where, x.desc);
    });
    if (!p.email && !p.phone) tips.push(['Contact', 'Add an email address or phone number.']);
    if (p.email && !/^\S+@\S+\.\S+$/.test(p.email)) tips.push(['Contact', 'The email address looks wrong.']);
    if (state.skill.filter(x => x.t1).length < 4) tips.push(['Skills', 'List at least four, using the words from the job ad.']);
    $('tips-list').innerHTML = tips.map(([where, tip]) => `<li><strong>${esc(where)}</strong> ${esc(tip)}</li>`).join('') || '<li>No problems found. Read it aloud once before you send it.</li>';
    $('tips-dialog').showModal();
}

function insertStarterBullets(item) {
    const starter = 'Led [project or task] for [team or client], resulting in [measurable result].\nImproved [process] by [number]% by [what you did].\nWorked with [who] to deliver [what] on [time or budget].';
    item.desc = item.desc.trim() ? item.desc.trimEnd() + '\n' + starter : starter;
    showToast('Replace the [brackets] with your own details', 'info', 4000);
}

// ===== JOB MATCH =====
const STOP_WORDS = new Set(`a about above across after all also an and any are as at be been being both but by can candidate candidates company could day do does each etc every excellent experience experienced for from full further get good great has have help high highly how if in including into is it its job join knowledge leading level like looking make many may more most must need needs new no not of on one only opportunity or other our out over own part people per plus preferred provide related required requirements responsibilities responsible role should skills some strong such team teams than that the their them then there these they this those through time to together under up us use using value very want we well what when where which while who will with within work working would year years you your ability able based benefits bonus ensure environment equal employer position salary successful understanding across minimum ideal seeking run key matters matter essential plus bonus across daily various team's want ensure help helping join offer offers per via within strong proven apply least degree`.split(/\s+/));
const stem = w => w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '') : w;
const words = text => (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#./&-]*/gu) || []).map(w => w.replace(/[./&-]+$/, ''));

function extractKeywords(text) {
    const counts = new Map();
    const add = (key, label, weight) => {
        const entry = counts.get(key) || { label, score: 0, n: 0 };
        entry.score += weight;
        entry.n++;
        counts.set(key, entry);
    };
    // Phrases never cross punctuation
    for (const chunk of text.split(/[,;:()\n•·|!?]|\.\s/)) {
        const ws = words(chunk), ok = ws.map(w => w.length > 1 && !STOP_WORDS.has(w) && !/^\d/.test(w));
        ws.forEach((w, i) => {
            if (!ok[i]) return;
            const label = chunk.match(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))?.[0] || w;
            add(stem(w), label, /[+#/\d]/.test(w) || new RegExp(`\\b${w.toUpperCase().replace(/[^A-Z0-9]/g, '\\$&')}\\b`).test(chunk) ? 2 : 1);
            if (ok[i + 1]) add(stem(w) + ' ' + stem(ws[i + 1]), label + ' ' + ws[i + 1], 1);
        });
    }
    const phrases = [...counts].filter(([k, v]) => k.includes(' ') && v.n > 1);
    const inPhrase = new Set(phrases.flatMap(([k]) => k.split(' ')));
    return [...phrases, ...[...counts].filter(([k]) => !k.includes(' ') && !inPhrase.has(k))]
        .sort((a, b) => b[1].score - a[1].score).slice(0, 25).map(([key, v]) => ({ key, label: v.label }));
}

function resumeText() {
    const { personalInfo: p } = getData();
    return [p.title, p.summary, ...[...LISTS, 'custom'].flatMap(t => state[t].flatMap(x => [x.t1, x.t2, x.desc]))].filter(Boolean).join('\n');
}

function runJobMatch() {
    const keywords = extractKeywords($('job-text').value);
    if (keywords.length < 5) return showToast('Paste the full job description first', 'warning');
    const have = ' ' + words(resumeText()).flatMap(w => [w, ...w.split(/[/&-]/)]).map(stem).join(' ') + ' ';
    const found = keywords.filter(k => have.includes(` ${k.key} `)), missing = keywords.filter(k => !found.includes(k));
    $('match-result').innerHTML = `
        <p><strong>${found.length} of ${keywords.length}</strong> key terms from the job ad appear in your resume.</p>
        <div class="match-bar"><div style="width:${found.length / keywords.length * 100}%"></div></div>
        <h4>Missing</h4>
        <p class="muted">Select one to add it to your skills. Only add what is true for you.</p>
        <div class="chips">${missing.map(k => `<button type="button" class="chip" data-term="${esc(k.label)}">+ ${esc(k.label)}</button>`).join('') || 'None'}</div>
        <h4>Found</h4>
        <div class="chips">${found.map(k => `<span class="chip found">${esc(k.label)}</span>`).join('') || 'None yet'}</div>`;
}

function onMatchClick(e) {
    const term = e.target.closest('[data-term]')?.dataset.term;
    if (!term) return;
    saveStateForUndo();
    state.skill.push({ id: newId(), t1: term[0].toUpperCase() + term.slice(1), val: 75 });
    structureChanged();
    runJobMatch();
}

// ===== IMPORT AN EXISTING RESUME =====
async function readPdf(file) {
    const pdfjs = await import('./lib/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', document.baseURI).href;
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
    const pdf = await task.promise;
    let text = '';
    for (let n = 1; n <= Math.min(pdf.numPages, 15); n++) {
        const { items } = await (await pdf.getPage(n)).getTextContent();
        let y = null, end = 0;
        for (const it of items) {
            if (!it.str.trim()) continue;
            const [, , , size, x, top] = it.transform;
            if (y !== null && Math.abs(top - y) > Math.max(2, Math.abs(size) * 0.4)) text += '\n';
            else if (y !== null && x - end > 1) text += x - end > 12 ? '   ' : ' ';
            text += it.str;
            y = top;
            end = x + it.width;
        }
        text += '\n';
    }
    task.destroy();
    return text;
}

// A .docx is a zip; pull out word/document.xml with the browser's own inflater
async function readDocx(file) {
    const buf = await file.arrayBuffer(), view = new DataView(buf);
    let end = buf.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This Word file could not be read.');
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
        const nameLength = view.getUint16(at + 28, true);
        if (new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLength)) === 'word/document.xml') {
            const local = view.getUint32(at + 42, true);
            const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
            let stream = new Blob([new Uint8Array(buf, start, view.getUint32(at + 20, true))]).stream();
            if (view.getUint16(at + 10, true) === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
            const xml = new DOMParser().parseFromString(await new Response(stream).text(), 'application/xml');
            return [...xml.getElementsByTagName('w:p')].map(p => [...p.getElementsByTagName('*')].map(el =>
                el.nodeName === 'w:t' ? el.textContent : el.nodeName === 'w:tab' && el.parentNode.nodeName === 'w:r' ? '   ' : el.nodeName === 'w:br' ? '\n' : '').join('')).join('\n');
        }
        at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    throw new Error('This Word file could not be read.');
}

const HEADINGS = [
    ['summary', /^(professional |career |profile |executive |personal )?(summary|profile|objective|statement)$|^about( me)?$/i],
    ['exp', /^(professional |work |relevant |employment |career )?(experience|history|employment)$|^work experience and .*$/i],
    ['edu', /^education( (and|&) (training|qualifications))?$|^(academic )?(background|qualifications)$/i],
    ['skill', /^(key |core |technical |professional )?(skills|competencies|expertise)( (and|&) .*)?$/i],
    ['lang', /^languages?$/i],
    ['ref', /^(references?|referees)$/i],
    ['contact', /^contact( details| information| info)?$/i],
    ['custom', /^(certifications?|certificates|projects?|awards?|honou?rs|publications?|volunteering|volunteer( experience| work)?|interests|hobbies|achievements|training|courses|memberships?)( (and|&) .*)?$/i]
];
const MONTH = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+|\d{1,2}[/.])?`;
const DATE_RE = new RegExp(String.raw`\(?${MONTH}(?:19|20)\d{2}\s*(?:-|–|—|to|until)\s*${MONTH}${RANGE_END}\)?|\(?\b${MONTH}(?:19|20)\d{2}\)?\s*$`, 'i');
const BULLET = /^[•·▪●◦‣*–-]\s*/;

function parseEntries(ls) {
    const entries = [];
    let current = null, pending = [];
    const headerLike = l => l.length < 80 && !BULLET.test(l) && !/[.;]$/.test(l);
    ls.forEach(line => {
        const date = !BULLET.test(line) && line.length < 120 && line.match(DATE_RE);
        if (date) {
            const rest = line.replace(date[0], '').replace(/^[\s|,–-]+|[\s|,–-]+$/g, '').trim();
            // Header lines just before a date belong to this entry, not the last one
            const before = [];
            const source = current ? current.lines : pending;
            while (source.length && before.length < (rest ? 1 : 2) && headerLike(source.at(-1)) && (!current || source.length > (current.t2 ? 0 : 1))) before.unshift(source.pop());
            const [t1 = '', t2 = ''] = [...before, rest].filter(Boolean).flatMap(x => x.split(/\s{3,}|\s+\|\s+/));
            current = { t1, t2, d: date[0].replace(/[()]/g, '').trim(), lines: [] };
            entries.push(current);
        } else if (current) {
            if (!current.t1) current.t1 = line;
            else if (!current.t2 && !current.lines.length && headerLike(line)) current.t2 = line;
            else current.lines.push(line);
        } else pending.push(line);
    });
    if (!entries.length && pending.length) entries.push({ t1: pending[0], t2: '', d: '', lines: pending.slice(1) });
    // Re-join lines that only wrapped
    return entries.map(({ t1, t2, d, lines: body }) => ({
        id: newId(), t1, t2, d,
        desc: body.reduce((out, l) => {
            const last = out.at(-1);
            if (last && !BULLET.test(l) && !/[.!?:]$/.test(last) && (/^[\p{Ll}\d(&]/u.test(l) || last.length > 70)) out[out.length - 1] = last + ' ' + l;
            else out.push(l.replace(BULLET, ''));
            return out;
        }, []).join('\n')
    }));
}

// "Role, Company" on one line, or the company listed first
const ROLE = /\b(manager|engineer|developer|director|coordinator|assistant|analyst|consultant|designer|officer|lead|head|specialist|administrator|teacher|nurse|intern|supervisor|executive|associate|technician|accountant|representative|advisor|chef|driver|founder|president)\b/i;
function fixEmployer(entry) {
    let { t1, t2 } = entry;
    const parts = !t2 && t1.match(/^(.+?)(?:,\s+|\s+at\s+|\s+[–—-]\s+)(.+)$/);
    if (parts) [, t1, t2] = parts;
    if (ROLE.test(t2) && !ROLE.test(t1)) [t1, t2] = [t2, t1];
    return { ...entry, t1, t2 };
}

function parseRated(ls, fallback) {
    const levels = { native: 100, fluent: 90, bilingual: 100, advanced: 85, professional: 80, intermediate: 60, conversational: 60, basic: 30, beginner: 25 };
    return ls.flatMap(l => l.replace(BULLET, '').replace(/^[A-Z][\w &/]{2,28}:\s+/, '').split(/[,;•·|]|\s{3,}/)).map(x => x.trim()).filter(x => x && x.length < 60)
        // A rating in its own column belongs to the name before it
        .reduce((out, x) => { if (/^\d+%$/.test(x) && out.length) out[out.length - 1] += ' ' + x; else out.push(x); return out; }, []).map(x => {
        const percent = x.match(/\s*[:(-]?\s*(\d{1,3})\s*%\)?$/);
        const level = Object.keys(levels).find(k => new RegExp(`\\b${k}\\b`, 'i').test(x));
        const name = (percent ? x.slice(0, percent.index) : fallback === 'lang' && level ? x.replace(/[\s:(–-]+(native|fluent|bilingual|advanced|professional|intermediate|conversational|basic|beginner).*$/i, '') : x).trim();
        return { id: newId(), t1: name, val: percent ? Math.min(100, +percent[1]) : fallback === 'lang' && level ? levels[level] : 75 };
    }).filter(x => x.t1);
}

function parseResume(text) {
    const info = { name: '', title: '', email: '', phone: '', loc: '', link: '', summary: '' };
    const s = blankState();
    const all = text.replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n').map(l => l.trim()).filter(l => l && !/^page \d+( of \d+)?$/i.test(l));

    info.email = text.match(/[\w.+-]+@[\w-]+\.[\w.-]*\w/)?.[0] || '';
    info.link = text.match(/(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|github\.com)\/[\w\-/%]+/i)?.[0] || text.match(/https?:\/\/[^\s|,]+/)?.[0] || '';
    info.phone = (text.match(/\+?\(?\d[\d\s().-]{7,17}\d/g) || []).find(x => { const n = x.replace(/\D/g, '').length; return n >= 8 && n <= 15 && !/^(19|20)\d{2}\s*-\s*(19|20)\d{2}$/.test(x); })?.trim() || '';

    const top = [], sections = [];
    let current = null;
    for (const line of all) {
        const clean = line.replace(/\s*\(continued\)$/i, '').replace(/[:\s]+$/, '').replace(/^[^\p{L}]+/u, '');
        const hit = clean.length < 45 && HEADINGS.find(([, re]) => re.test(clean));
        if (hit) {
            const existing = sections.find(x => x.type === hit[0] && (hit[0] !== 'custom' || x.title === clean));
            current = existing || { type: hit[0], title: clean, lines: [] };
            if (!existing) sections.push(current);
        } else (current ? current.lines : top).push(line);
    }

    // Name, title and location come from the lines that are not contact details
    const strip = l => [info.email, info.phone, info.link].filter(Boolean).reduce((t, v) => t.replace(v, ''), l);
    const pieces = ls => ls.flatMap(l => strip(l).split(/\s*[|•·]\s*|\s{3,}/)).map(x => x.replace(/^(e-?mail|phone|tel|mobile|address|location|linkedin)\s*:?\s*/i, '').trim()).filter(x => /\p{L}{2}/u.test(x));
    const head = pieces(top), contact = pieces(sections.find(x => x.type === 'contact')?.lines || []);
    const isPlace = x => x.length < 60 && /^[\p{L} .'-]+,\s*[\p{L} .'-]+(\s\d{3,6})?(,\s*[\p{L} .'-]+)?$/u.test(x);
    info.name = head.shift() || '';
    if (head[0] && !isPlace(head[0]) && head[0].length < 70) info.title = head.shift();
    const place = [...contact, ...head].find(isPlace) || '';
    info.loc = place;

    for (const { type, title, lines: ls } of sections) {
        if (!ls.length) continue;
        if (type === 'summary') info.summary = ls.reduce((out, l) => out && !/[.!?]$/.test(out) ? out + ' ' + l : out + (out ? '\n\n' : '') + l, '');
        if (type === 'exp') s.exp = parseEntries(ls).map(fixEmployer);
        if (type === 'edu') s.edu = parseEntries(ls);
        if (type === 'skill') s.skill = parseRated(ls);
        if (type === 'lang') s.lang = parseRated(ls, 'lang');
        if (type === 'ref' && !/available (up)?on request/i.test(ls.join(' '))) s.ref = [{ id: newId(), t1: ls[0], t2: ls[1] || '', d: '', desc: ls.slice(2).join('\n') }];
        if (type === 'custom') ls.forEach(l => s.custom.push({ id: newId(), sectionName: title, t1: l.replace(BULLET, ''), t2: '', d: '', desc: '' }));
    }
    if (!info.summary) info.summary = head.filter(x => x !== place && x.length > 80).join('\n\n');
    return { state: s, personalInfo: info };
}

async function importResume() {
    const file = $('import-file').files[0], button = $('import-btn');
    button.disabled = true;
    try {
        let text = $('import-text').value;
        if (file) {
            if (file.size > 15e6) throw new Error('That file is too large (15 MB at most).');
            const name = file.name.toLowerCase();
            if (name.endsWith('.pdf')) text = await readPdf(file);
            else if (name.endsWith('.docx')) text = await readDocx(file);
            else if (name.endsWith('.txt')) text = await file.text();
            else throw new Error('Choose a PDF, .docx or .txt file.');
        }
        if (text.trim().length < 40) throw new Error(file ? 'No text found. If this is a scan, paste the text instead.' : 'Choose a file or paste your resume text.');
        const { tpl, accent, side, font } = state;
        openNew(parseResume(text), { tpl, accent, side, font });
        $('import-dialog').close();
        $('import-text').value = '';
        $('import-file').value = '';
        showToast('Imported. Check every field: layouts vary, so some text may be in the wrong place.', 'warning', 8000);
    } catch (e) {
        console.error('Import failed:', e);
        showToast(e.message || 'That file could not be read', 'error', 6000);
    } finally {
        button.disabled = false;
    }
}

// ===== START =====
let pendingTemplate = 1;

function startBuilder(templateId) {
    document.body.classList.replace('landing-mode', 'builder-mode');
    closeMobileMenu();
    setView('edit');
    fitPreview();
    pendingTemplate = templateId || state.tpl;
    if (currentDoc) {
        if (templateId) pickTemplate(templateId);
        render();
    } else {
        state.tpl = pendingTemplate;
        updateDesignControls();
        render();
        updateSaveStatus('Not saved yet');
        $('start-dialog').showModal();
    }
}

function startWith(kind) {
    $('start-dialog').close();
    $('resumes-dialog').close();
    if (kind === 'import') return $('import-dialog').showModal();
    openNew(kind === 'sample' ? SAMPLE : { state: blankState(), personalInfo: {} }, { tpl: pendingTemplate });
    if (kind === 'blank' && innerWidth > 768) $('in-name').focus();
}

function backToLanding() {
    flushSave();
    document.body.classList.replace('builder-mode', 'landing-mode');
    updateContinueButton();
    scrollTo(0, 0);
}

function toggleMobileMenu() {
    const open = $('mobile-menu').classList.toggle('active'), btn = document.querySelector('.mobile-menu-btn');
    btn.innerHTML = `<i class="fas fa-${open ? 'times' : 'bars'}"></i>`;
    btn.setAttribute('aria-expanded', open);
}

function closeMobileMenu() {
    if ($('mobile-menu').classList.contains('active')) toggleMobileMenu();
}

function toggleSidebar() {
    const hidden = $('editor').classList.toggle('hidden');
    $('sidebar-toggle-label').textContent = hidden ? 'Show editor' : 'Hide editor';
    $('sidebar-toggle').setAttribute('aria-expanded', !hidden);
}

// Phones show either the editor or the preview
function setView(view) {
    document.body.dataset.view = view;
    document.querySelectorAll('[data-view-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.viewTab === view));
    scrollTo(0, 0);
    if (view === 'preview') {
        fitPreview();
        render(); // page breaks can only be measured while visible
    }
}

const setPreviewZoom = zoom => { $('cv-pages-container').style.zoom = zoom; };

function fitPreview() {
    if (exporting) return;
    const pane = $('preview-pane'), cs = getComputedStyle(pane);
    const available = pane.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (available > 0) setPreviewZoom(Math.min(1, available / A4_WIDTH));
}

function showToast(message, type = 'info', duration = 3000) {
    const icon = { success: 'fa-check-circle', error: 'fa-times-circle', warning: 'fa-exclamation-triangle' }[type] || 'fa-info-circle';
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${esc(message)}</span>`;
    // An open dialog covers everything outside it
    (document.querySelector('dialog[open]') || document.body).appendChild($('toast-container'));
    $('toast-container').appendChild(toast);
    setTimeout(() => toast.remove(), duration);
}

// ===== EXPORT =====
let exporting = false;

async function withExport(label, work) {
    if (exporting) return;
    if (!$('preview-pane').offsetWidth) setView('preview');
    exporting = true;
    document.body.classList.add('exporting'); // hides the page labels
    setPreviewZoom(1);
    render();
    showToast(`Preparing ${label}…`, 'info', 1500);
    try {
        if (/\[[^\]]+\]/.test(resumeText())) showToast('Your resume still has [placeholder] text in it', 'warning', 6000);
        await document.fonts.ready;
        await work([...document.querySelectorAll('.cv-page')]);
    } catch (e) {
        console.error('Export failed:', e);
        showToast(`Could not create the ${label}. ${e.message}`, 'error', 6000);
    } finally {
        exporting = false;
        document.body.classList.remove('exporting');
        fitPreview();
    }
}

async function pageCanvas(page) {
    await loadScript('lib/html2canvas.min.js');
    const height = Math.max(Math.round(A4_HEIGHT), page.scrollHeight);
    return html2canvas(page, {
        scale: 2, useCORS: true, logging: false, width: 794, height, windowWidth: 1280, windowHeight: height,
        ignoreElements: el => el.id === 'landing-page' || el.id === 'editor' || el.nodeName === 'DIALOG' || el.id === 'toast-container'
    });
}

// Each line of visible text with its position
function textLines(page) {
    const origin = page.getBoundingClientRect(), out = [], range = document.createRange();
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.data.trim() || node.parentElement.closest('.page-indicator, .lang-dots')) continue;
        const size = parseFloat(getComputedStyle(node.parentElement).fontSize);
        // A name that wraps in the design must still read as one name
        const whole = !!node.parentElement.closest('.name');
        let line = null;
        for (const m of node.data.matchAll(/\S+/g)) {
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            const r = range.getBoundingClientRect();
            if (line && (whole || Math.abs(r.top - line.top) < 3)) {
                line.text += ' ' + m[0];
                line.right = Math.max(line.right, r.right);
            } else {
                line = { text: m[0], left: r.left, right: r.right, top: r.top, height: r.height, size };
                out.push(line);
            }
        }
    }
    return out.map(l => ({ text: l.text, x: l.left - origin.left, width: l.right - l.left, y: l.top - origin.top + l.height / 2 + l.size * 0.35, size: l.size }));
}

// The picture keeps the design exact. The same words are laid over it as real,
// invisible text, so the PDF can be searched, copied and read by hiring software.
async function savePdf(pages, filename) {
    await loadScript('lib/jspdf.umd.min.js');
    const pdf = new window.jspdf.jsPDF({ unit: 'px', format: [A4_WIDTH, A4_HEIGHT], hotfixes: ['px_scaling'], compress: true });
    const perPage = pages.map(textLines);
    const basic = /^[\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122]*$/;

    if (perPage.flat().some(l => !basic.test(l.text))) {
        const bytes = new Uint8Array(await (await fetch('lib/DejaVuSans.ttf')).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        pdf.addFileToVFS('DejaVuSans.ttf', btoa(binary));
        pdf.addFont('DejaVuSans.ttf', 'DejaVu', 'normal');
        if (perPage.flat().some(l => /[\u0900-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(l.text))) {
            showToast('Text in this script is not searchable in the PDF. Use Print, then Save as PDF, instead.', 'warning', 8000);
        }
    }

    for (const [i, page] of pages.entries()) {
        const canvas = await pageCanvas(page);
        const fit = Math.min(1, A4_HEIGHT / (canvas.height / 2)); // only a long cover letter shrinks
        if (i) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, A4_WIDTH * fit, canvas.height / 2 * fit);
        for (const l of perPage[i]) {
            pdf.setFont(basic.test(l.text) ? 'helvetica' : 'DejaVu', 'normal');
            pdf.setFontSize(l.size * fit * 0.75);
            const natural = pdf.getTextWidth(l.text);
            pdf.text(l.text, l.x * fit, l.y * fit, { renderingMode: 'invisible', horizontalScale: natural ? l.width * fit / natural : 1 });
        }
    }
    pdf.setProperties({ title: filename.replace(/_/g, ' ').replace(/\.pdf$/, ''), creator: 'ResumeFlow' });
    pdf.save(filename);
}

const downloadPDF = () => withExport('PDF', pages => savePdf(pages, `${fileSafe($('in-name').value)}_Resume.pdf`));

const downloadImage = () => withExport('image', async pages => {
    const shots = [];
    for (const page of pages) shots.push(await pageCanvas(page));
    const out = document.createElement('canvas');
    out.width = shots[0].width;
    out.height = shots.reduce((h, c) => h + c.height, 0);
    const ctx = out.getContext('2d');
    let y = 0;
    for (const c of shots) { ctx.drawImage(c, 0, y); y += c.height; }
    const blob = await new Promise(done => out.toBlob(done));
    if (!blob) throw new Error('The resume is too long for one image.');
    downloadBlob(blob, `${fileSafe($('in-name').value)}_Resume.png`);
});

const downloadHTML = () => withExport('HTML file', async pages => {
    const name = $('in-name').value || 'Resume';
    const vars = ['--primary', '--side-bg', '--side-text'].map(v => `${v}: ${document.documentElement.style.getPropertyValue(v)};`).join(' ');
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(name)} - Resume</title>
<link href="https://fonts.googleapis.com/css2?family=${state.font.replace(/ /g, '+')}:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
<style>
${$('app-css').textContent}
:root { ${vars} }
body { margin: 20px; background: #f5f5f5; }
.cv-page { margin: 20px auto; }
.page-indicator { display: none; }
@media print { body { margin: 0; background: white; } .cv-page { margin: 0; box-shadow: none; } }
</style>
</head>
<body>
${pages.map(p => p.outerHTML).join('\n')}
</body>
</html>`;
    downloadBlob(new Blob([html], { type: 'text/html' }), `${fileSafe(name)}_Resume.html`);
});

function downloadWord() {
    const d = getData(), p = d.personalInfo, accent = state.accent;
    const heading = t => `<h2 style="font-size:12pt; color:${accent}; text-transform:uppercase; border-bottom:1px solid #ccc; margin:14pt 0 4pt;">${esc(t)}</h2>`;
    const para = t => `<p style="margin:3pt 0;">${esc(t)}</p>`;
    const entry = x => `<p style="margin:8pt 0 0;"><b>${esc(x.t1)}</b>${x.d ? ` &nbsp;|&nbsp; <span style="color:#666;">${esc(x.d)}</span>` : ''}</p>
        ${x.t2 ? `<p style="margin:0; color:${accent};">${esc(x.t2)}</p>` : ''}
        ${lines(x.desc).length ? `<ul style="margin:2pt 0 0 18pt;">${lines(x.desc).map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`;
    const body = state.sectionOrder.filter(id => visible(d, id)).map(id => {
        const name = id.slice('custom:'.length);
        const items = id === 'summary' ? lines(p.summary).map(para) : (state[id] || state.custom.filter(x => x.sectionName === name)).map(entry);
        return items.length ? heading(SECTION_META[id]?.label || name) + items.join('') : '';
    }).join('');
    const names = type => state[type].filter(x => x.t1).map(x => x.t1);
    const rated = (type, label) => visible(d, type) && names(type).length ? heading(label) + para(names(type).join(', ')) : '';

    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(p.name)} - Resume</title>
<style>@page { size: A4; margin: 2cm; } body { font-family: '${state.font}', Arial, sans-serif; font-size: 10.5pt; line-height: 1.35; }</style></head>
<body>
<h1 style="font-size:22pt; margin:0;">${esc(p.name)}</h1>
<p style="margin:0; font-size:12pt; color:${accent};">${esc(p.title)}</p>
<p style="margin:4pt 0 0; color:#555;">${[p.email, p.phone, p.loc, p.link].filter(Boolean).map(esc).join(' | ')}</p>
${body}${rated('skill', 'Skills')}${rated('lang', 'Languages')}
</body></html>`;
    downloadBlob(new Blob(['\ufeff', html], { type: 'application/msword' }), `${fileSafe(p.name)}_Resume.doc`);
    showToast('Word file downloaded', 'success');
}

function printCV() {
    if (!$('preview-pane').offsetWidth) setView('preview');
    window.print();
}

// ===== COVER LETTER =====
function showCoverLetter() {
    $('cl-position').value ||= $('in-title').value;
    updateCoverPreview();
    $('cover-dialog').showModal();
}

function insertCoverTemplate() {
    if ($('cl-content').value.trim() && !confirm('Replace the letter you have written?')) return;
    const p = getData().personalInfo, job = latestJob(), years = yearsOfExperience();
    const position = $('cl-position').value || '[position]', company = $('cl-company').value || '[company]';
    const skills = state.skill.filter(x => x.t1).slice(0, 3).map(x => x.t1).join(', ') || '[your key skills]';
    $('cl-content').value = `I am writing to apply for the ${position} position at ${company}.

${job ? `${isCurrent(job) ? 'I am currently' : 'I was most recently'} ${job.t1 || p.title || '[your role]'}${job.t2 ? ` at ${job.t2}` : ''}` : `My background is in ${p.title || '[your field]'}`}${years > 0 ? `, and I have ${years}+ year${years > 1 ? 's' : ''} of experience` : ''}. My strengths include ${skills}.

One example of my work: [describe a result you are proud of, with a number if you can]. I would bring the same approach to ${company}.

I am interested in ${company} because [give one specific reason].

I would welcome the chance to talk about how I can help your team. Thank you for your time.`;
    updateCoverPreview();
}

function updateCoverPreview() {
    const p = getData().personalInfo, v = id => $(id).value.trim();
    const contact = [p.email, p.phone, p.loc].filter(Boolean).map(esc).join(' • ');
    $('cover-page').innerHTML = `
        <div style="background:${state.side}; color:${isDark(state.side) ? '#fff' : '#1e293b'}; padding:40px 56px;">
            <div style="font-size:26pt; font-weight:800; line-height:1.15;">${esc(p.name || 'Your Name')}</div>
            <div style="font-size:12pt; font-weight:600; margin-top:4px;">${esc(p.title)}</div>
            <div style="font-size:10pt; margin-top:12px; opacity:0.9;">${contact}</div>
        </div>
        <div style="padding:36px 56px; font-size:10.5pt; line-height:1.6;">
            <div>${esc(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }))}</div>
            <div style="margin:16px 0;">${[v('cl-manager'), v('cl-company')].filter(Boolean).map(esc).join('<br>')}</div>
            <div style="margin-bottom:14px;">Dear ${esc(v('cl-manager') || 'Hiring Manager')},</div>
            ${lines($('cl-content').value).map(l => `<p style="margin:0 0 12px;">${esc(l)}</p>`).join('')}
            <div style="margin-top:22px;">Sincerely,</div>
            <div style="margin-top:12px; font-weight:700;">${esc(p.name || 'Your Name')}</div>
        </div>`;
    $('cover-page').style.fontFamily = `'${state.font}', sans-serif`;
    // The original stays off-screen at full size for the export
    const copy = $('cover-page').cloneNode(true);
    copy.removeAttribute('id');
    $('cover-preview').replaceChildren(copy);
}

async function downloadCoverLetter() {
    if (!$('cl-content').value.trim()) return showToast('Write your letter first', 'warning');
    if (/\[[^\]]+\]/.test($('cl-content').value)) showToast('Your letter still has [placeholder] text in it', 'warning', 6000);
    updateCoverPreview();
    try {
        await savePdf([$('cover-page')], `${fileSafe($('in-name').value)}_Cover_Letter.pdf`);
    } catch (e) {
        console.error('Cover letter failed:', e);
        showToast('Could not create the PDF. ' + e.message, 'error', 6000);
    }
}

// ===== KEYBOARD SHORTCUTS =====
document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !document.body.classList.contains('builder-mode') || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    // While typing, the browser's own text undo is the right one
    const typing = e.target.matches('textarea, input:not([type=range]):not([type=checkbox])');
    const action = key === 's' ? saveCV : key === 'p' ? downloadPDF
        : typing ? null : key === 'z' ? (e.shiftKey ? redo : undo) : key === 'y' ? redo : null;
    if (!action) return;
    e.preventDefault();
    action();
});

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    buildDesignControls();
    for (const id of Object.values(FIELDS)) $(id).addEventListener('input', () => { if (id === 'in-sum') updateCharCounter(); changed(); });
    $('dynamic-editors').addEventListener('input', onEditorInput);
    $('dynamic-editors').addEventListener('click', onEditorClick);
    $('resume-list').addEventListener('click', onResumeListClick);
    $('match-result').addEventListener('click', onMatchClick);
    $('cover-dialog').addEventListener('input', updateCoverPreview);
    $('json-import').addEventListener('change', handleJSONImport);
    // Click outside a dialog closes it
    document.querySelectorAll('dialog').forEach(d => d.addEventListener('mousedown', e => { if (e.target === d) d.close(); }));

    let saved = null;
    try { saved = localStorage.getItem(CURRENT_KEY); } catch { /* storage unavailable */ }
    const doc = (saved && store.get(saved)) || store.all()[0];
    if (doc) openDoc(doc.id);
    else applyData(SAMPLE);

    updateContinueButton();
    fillGallery($('landing-templates'), LANDING_TEMPLATES, SAMPLE, startBuilder);
    new ResizeObserver(fitPreview).observe($('preview-pane'));

    addEventListener('scroll', () => $('landing-nav').classList.toggle('scrolled', scrollY > 50), { passive: true });
    addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
    // A font that arrives late changes where pages break
    document.fonts.addEventListener('loadingdone', () => { if (!exporting) render(); });

    if (location.hash === '#builder') startBuilder();
});
