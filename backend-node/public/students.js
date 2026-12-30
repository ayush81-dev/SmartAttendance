import { el, node, icon } from './ui.js';
import { control, edit, field, input, pick } from './planning.js';
import { request } from './api.js';
import { notice } from './dashboard.js';

function identity({ id, name, roll_no }) {
  return { id, name, roll_no };
}

function checkLine(text, required = false) {
  const box = node('input');
  box.type = 'checkbox';
  box.required = required;
  const label = node('label', '', 'selection-line');
  label.append(box, node('span', text));
  return { label, box };
}

function studentAccess(person, context) {
  const action = !person.username ? 'create' : person.active ? 'suspend' : 'resume';
  const title = { create:'Create account', suspend:'Suspend access', resume:'Resume access' }[action];
  const info = {
    create: 'Verify the student in person. They will set their own password using a one-time code.',
    suspend: 'This ends the student’s sessions and blocks sign-in. Their enrollment and attendance stay intact.',
    resume: 'The student can sign in again with their existing password.'
  };
  const account = input('text', person.username || '', 50);
  account.required = true;
  account.minLength = 3;
  account.readOnly = action !== 'create';
  account.autocomplete = 'off';
  const fields = [field('Student username', account)];
  const password = input('password', '', 128);
  password.autocomplete = 'current-password';
  password.required = true;
  if (context.sample) fields.push(node('p', 'Sample only. No password or real account is used.'));
  else fields.push(field('Your administrator password', password));
  let response;
  edit({
    title, context: person.name + ' · ' + person.roll_no, fields: [node('p', info[action]), ...fields], submit: title,
    save: async () => {
      response = await request('/admin/private/student-access', {
        action, cohortId:context.source.id, student:identity(person), username:account.value.trim(),
        adminPassword:password.value
      });
    },
    reload: () => {
      if (response.code) notice('Activation code for ' + account.value.trim(),
        'Share this code privately. Choose Forgot password? at sign-in and set a password within 10 minutes.', response);
      else notice(context.sample ? 'Sample access updated' : 'Access updated',
        person.name + ' · ' + account.value.trim() + ' · ' + (action === 'suspend' ? 'Suspended' : 'Active'));
      response = null;
      return context.reload();
    }
  });
  el('editor').addEventListener('close', () => { password.value = ''; }, { once:true });
  (action === 'create' ? account : context.sample ? el('submit-edit') : password).focus();
}

export function moveStudents(roster, context, promote = true) {
  const { source, classes, caption, reload } = context;
  const choices = classes.filter(c => c.id !== source.id && (!promote ||
    (c.department.toLowerCase() === source.department.toLowerCase() && c.semester === source.semester + 1)));
  if (!choices.length) {
    el('editor').close();
    notice('Create a destination class', promote
      ? 'Use + beside the class selector to create the next semester in this department. Return to this roster to promote students.'
      : 'Use + beside the class selector to create another class before transferring a student.');
    return;
  }
  const select = pick([['', 'Select a class'], ...choices.map(c => [c.id, caption(c)])]);
  select.required = true;
  const fields = [field('Destination class', select)];
  let selected = () => roster;
  if (promote) {
    const all = checkLine('Select all students');
    const list = node('div', '', 'promotion-list');
    const count = node('strong');
    const entries = roster.map(person => {
      const option = checkLine(person.roll_no + ' · ' + person.name);
      list.append(option.label);
      return option.box;
    });
    selected = () => roster.filter((_, i) => entries[i].checked);
    function update() {
      const n = selected().length;
      count.textContent = n + ' of ' + roster.length + ' selected';
      all.box.checked = n === roster.length;
      all.box.indeterminate = n > 0 && n < roster.length;
    }
    all.box.onchange = () => { entries.forEach(box => { box.checked = all.box.checked; }); update(); };
    list.onchange = update;
    update();
    fields.push(all.label, list, count);
  }
  const confirm = checkLine('I have checked the students and destination class.', true);
  select.onchange = () => { confirm.box.checked = false; };
  for (const field of fields.slice(1)) field.addEventListener('change', () => { confirm.box.checked = false; });
  fields.push(node('p', 'Closed attendance stays in the original class. This signs the selected students out.'), confirm.label);
  let result;
  edit({
    title: promote ? 'Promote students' : 'Transfer student',
    context: (promote ? '' : roster[0].name + ' · ' + roster[0].roll_no + ' · ') + caption(source),
    fields, submit: promote ? 'Confirm promotion' : 'Confirm transfer',
    save: async () => {
      const people = selected();
      if (!people.length || people.length > 500) throw new Error('Select 1–500 students.');
      result = await request('/admin/students', {
        action:promote ? 'promote' : 'transfer', cohortId:source.id, destination:Number(select.value), students:people.map(identity)
      });
    },
    reload: () => {
      notice(promote ? 'Promotion complete' : 'Transfer complete',
        result.changed + (result.changed === 1 ? ' student moved to ' : ' students moved to ') + select.selectedOptions[0].text);
      return reload();
    }
  });
  select.focus();
}

export function manageStudent(person, context) {
  const full = input('text', person.name, 100);
  const roll = input('text', person.roll_no, 40);
  full.required = roll.required = true;
  const access = person.username ? person.username + ' · ' + (person.active ? 'Active' : 'Suspended') : 'No account';
  const actions = node('div', '', 'student-actions');
  actions.append(node('strong', 'Student sign-in'), node('p', access),
    control(!person.username ? 'Create account' : person.active ? 'Suspend access' : 'Resume access',
      () => studentAccess(person, context)),
    control('Transfer student', () => moveStudents([person], context, false)));
  edit({
    title:'Student profile', context:context.caption(context.source),
    fields:[field('Full name', full), field('Roll number', roll),
      node('p', 'Saving updates the name and roll number on past reports and signs this student out. Their username stays the same.'), actions],
    submit:'Save profile',
    save: () => request('/admin/students', { action:'edit', students:[identity(person)],
      cohortId:context.source.id, name:full.value, roll_no:roll.value }),
    reload:context.reload
  });
  function changed() {
    const dirty = full.value !== person.name || roll.value !== person.roll_no;
    el('submit-edit').disabled = !dirty;
    for (const button of actions.querySelectorAll('button')) button.disabled = dirty;
  }
  full.oninput = roll.oninput = changed;
  changed();
  full.focus();
}
