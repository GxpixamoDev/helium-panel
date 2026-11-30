'use strict';
const $ = (selector) => document.querySelector(selector);
const dialog = $('dialog');
const content = $('#dialog-body');
const key = 'helium-local-workspace-v1';
const defaults = {
    servers: [
        { name: 'Survival world', runtime: 'Minecraft Java', running: true, ram: 96 },
        { name: 'Creative lab', runtime: 'Luanti', running: true, ram: 48 },
        { name: 'Staging', runtime: 'Java fixture', running: false, ram: 32 },
    ],
    log: [],
    still: false,
};
let state;
try {
    state = JSON.parse(localStorage.getItem(key)) || defaults;
} catch {
    state = defaults;
}
const save = () => {
    try {
        localStorage.setItem(key, JSON.stringify(state));
    } catch {
        // Keep the current session usable when browser storage is unavailable.
    }
};
function element(tag, text, className) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (className) e.className = className;
    return e;
}
function button(text, action, className) {
    const b = element('button', text, className);
    b.type = 'button';
    b.onclick = action;
    return b;
}
function record(text) {
    state.log.unshift({ text, at: Date.now() });
    state.log = state.log.slice(0, 25);
    save();
}
function openDialog(title) {
    $('#dialog-title').textContent = title;
    content.replaceChildren();
    if (!dialog.open) dialog.showModal();
}
function feedback(text) {
    const n = $('#notice');
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(feedback.timer);
    feedback.timer = setTimeout(() => n.classList.remove('show'), 2200);
}
function manage(server) {
    openDialog(server.name);
    content.append(element('p', server.runtime + ' · ' + (server.running ? 'Running' : 'Stopped')));
    const actions = element('div', undefined, 'actions');
    actions.append(
        button(
            server.running ? 'Stop server' : 'Start server',
            () => {
                server.running = !server.running;
                record(server.name + (server.running ? ' started' : ' stopped'));
                render();
                manage(server);
            },
            'primary',
        ),
        button('Delete…', () => {
            openDialog('Delete ' + server.name + '?');
            content.append(
                element('p', 'Remove this sample server from the local prototype.'),
                button('Delete server', () => {
                    state.servers.splice(state.servers.indexOf(server), 1);
                    record(server.name + ' deleted');
                    dialog.close();
                    render();
                }),
                button('Cancel', () => manage(server)),
            );
        }),
    );
    content.append(actions);
}
function spark(card, value, max) {
    const canvas = element('canvas');
    canvas.width = 160;
    canvas.height = 44;
    canvas.setAttribute('aria-hidden', 'true');
    card.append(canvas);
    const c = canvas.getContext('2d');
    c.lineWidth = 2;
    c.strokeStyle = '#eee';
    const count = Math.max(0, Math.min(24, Math.round((24 * value) / max)));
    for (let i = 0; i < 24; i++) {
        const h = 7 + i * 1.4;
        c.fillStyle = i < count ? '#ccc' : '#555';
        c.fillRect(i * 6.6, 44 - h, 3, h);
    }
}
function render() {
    document.documentElement.classList.toggle('still', state.still);
    const online = state.servers.filter((s) => s.running);
    const mem = online.reduce((sum, s) => sum + s.ram, 0);
    $('#summary').textContent = online.length + ' of ' + state.servers.length + ' sample servers running.';
    const metrics = $('#metrics');
    metrics.replaceChildren();
    for (const [label, value, unit, max] of [
        ['Active servers', online.length, '/ ' + state.servers.length, Math.max(1, state.servers.length)],
        ['Sample memory', mem, 'MiB', 512],
        ['VM budget', 512, 'MiB', 512],
    ]) {
        const card = element('div', undefined, 'metric glass'),
            number = element('strong', String(value));
        number.append(element('small', unit));
        card.append(element('label', label), number);
        spark(card, value, max);
        metrics.append(card);
    }
    const rows = $('#rows');
    rows.replaceChildren();
    state.servers.forEach((s) => {
        const tr = element('tr'),
            name = element('td'),
            action = button('', () => manage(s), 'server-name');
        const label = element('span', s.name);
        label.append(element('small', s.runtime));
        action.append(
            element('span', s.runtime === 'Luanti' ? '◇' : s.runtime === 'Java fixture' ? '›_' : '▧', 'server-icon'),
            label,
        );
        name.append(action);
        const status = element('td');
        status.append(element('span', s.running ? 'Running' : 'Stopped', 'status' + (s.running ? '' : ' off')));
        const more = element('td');
        const control = button('···', () => manage(s), 'more');
        control.setAttribute('aria-label', 'Manage ' + s.name);
        more.append(control);
        tr.append(name, status, element('td', s.running ? s.ram + ' MiB' : '—'), more);
        rows.append(tr);
    });
    if (!state.servers.length) {
        const tr = element('tr'),
            cell = element('td', 'No sample servers. Choose New server to create one.');
        cell.colSpan = 4;
        tr.append(cell);
        rows.append(tr);
    }
    const log = $('#log');
    log.replaceChildren();
    for (const entry of state.log) {
        const li = element('li', entry.text);
        li.append(element('time', new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
        log.append(li);
    }
    if (!state.log.length) log.append(element('li', 'No actions yet in this session.'));
}
$('#new').onclick = () => {
    openDialog('New sample server');
    const form = element('form'),
        name = element('input'),
        runtime = element('select');
    name.required = true;
    name.maxLength = 55;
    name.placeholder = 'Server name';
    for (const r of ['Minecraft Java', 'Luanti', 'Java fixture']) runtime.append(element('option', r));
    for (const [text, input] of [
        ['Name', name],
        ['Runtime', runtime],
    ]) {
        const label = element('label', text, 'field');
        label.append(input);
        form.append(label);
    }
    const submit = element('button', 'Create server', 'primary');
    form.append(submit);
    form.onsubmit = (e) => {
        e.preventDefault();
        if (!name.value.trim()) {
            name.focus();
            return;
        }
        state.servers.push({ name: name.value.trim(), runtime: runtime.value, running: false, ram: 32 });
        record(name.value.trim() + ' created');
        dialog.close();
        render();
        feedback('Server created');
    };
    content.append(form);
    name.focus();
};
function search() {
    openDialog('Find server');
    const input = element('input'),
        label = element('label', 'Server name', 'field'),
        results = element('div');
    label.append(input);
    content.append(label, results);
    input.oninput = () => {
        results.replaceChildren();
        for (const s of state.servers.filter((s) => s.name.toLowerCase().includes(input.value.toLowerCase())))
            results.append(button(s.name, () => manage(s), 'result'));
        if (!results.children.length) results.textContent = 'No matching servers.';
    };
    input.oninput();
    input.focus();
}
$('#search').onclick = search;
document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !dialog.open) {
        e.preventDefault();
        search();
    }
});
$('#settings').onclick = () => {
    openDialog('Settings');
    const b = button('', () => {
        state.still = !state.still;
        save();
        render();
        update();
    });
    function update() {
        b.textContent = state.still ? 'Enable animations' : 'Reduce animations';
    }
    update();
    content.append(b);
};
$('#close').onclick = () => dialog.close();
dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    }
});
for (const icon of document.querySelectorAll('[data-icon]')) {
    icon.textContent = { overview: '⊞', servers: '▤', activity: '⌁', settings: '⚙', search: '⌕' }[icon.dataset.icon];
    icon.setAttribute('aria-hidden', 'true');
}
function select() {
    const h = location.hash || '#overview';
    for (const a of document.querySelectorAll('nav a')) {
        const active = a.hash === h;
        a.classList.toggle('active', active);
        if (active) {
            a.setAttribute('aria-current', 'location');
            $('#location').textContent = a.lastChild.textContent;
        } else a.removeAttribute('aria-current');
    }
}
window.addEventListener('hashchange', select);
select();
$('#date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
render();
