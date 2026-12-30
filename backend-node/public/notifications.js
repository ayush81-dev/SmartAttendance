import { request } from './api.js';
import { el, node, formatDate } from './ui.js';
import { control } from './planning.js';
import { summarize } from './summary.mjs';

// Reuse the scoped report and leave endpoints. No inbox or records persist on this device.
export function setupNotifications(open) {
  const dialog = el('notifications');
  const list = el('notification-list');
  let sequence = 0;
  const close = () => {
    sequence++;
    list.replaceChildren();
    dialog.close();
  };
  el('close-notifications').onclick = close;
  dialog.oncancel = close;

  return async function show(personal, subject, name) {
    const current = ++sequence;
    list.textContent = 'Checking attendance and leave…';
    dialog.showModal();
    try {
      const session = await request('/session');
      if (current !== sequence) return;
      const month = session.date.slice(0, 7);
      const params = new URLSearchParams();
      if (!personal) params.set('subjectId', subject);
      const [report, leaves] = await Promise.all([
        request('/report?month=' + month + '&' + params),
        request('/leave?' + params)
      ]);
      if (current !== sequence) return;
      const low = summarize(report).entries.filter(item => item.below);
      const link = (text, route) => control(text, () => {
        close();
        open(route, month);
      }, 'alert-link');
      const period = new Date(month + '-01T12:00:00').toLocaleDateString('en-GB', {month:'long',year:'numeric'});
      list.replaceChildren(node('h3', personal ? period : name + ' · ' + period));
      if (!report.rows.length) list.append(node('p', 'No closed classes this month.'));
      else if (!low.length) list.append(node('p', 'No attendance below 75%.'));
      else if (personal) {
        for (const item of low) {
          list.append(node('p', item.name + ' · ' + item.rate + '%', 'low'));
        }
        list.append(link('Check my attendance', 'reports'));
      } else {
        list.append(link(low.length + (low.length === 1 ? ' student' : ' students') + ' below 75%', 'reports'));
      }
      list.append(node('h3', 'Leave requests'));
      const pending = leaves.filter(item => item.status === 'pending').length;
      list.append(node('p', pending ? pending + ' awaiting review' : 'No pending requests.'));
      if (personal) {
        const recent = leaves.filter(item => item.decided_at)
          .sort((a, b) => b.decided_at.localeCompare(a.decided_at)).slice(0, 5);
        for (const item of recent) {
          const row = node('p', item.subject + ' · ' + formatDate(item.starts) + ' · ');
          row.append(node('strong', item.status === 'approved' ? 'Approved' : 'Rejected', item.status));
          list.append(row);
        }
      }
      if (leaves.length) list.append(link(personal ? 'View my requests' : 'Review leave', 'leave'));
    } catch (error) {
      if (current === sequence) list.replaceChildren(node('p', error.message, 'error'));
    }
  };
}
