// Firefox asks separately before an extension may touch websites. This page
// (opened after install, and from the toolbar button) asks with one click.
const api = typeof browser !== 'undefined' ? browser : chrome;
const ORIGINS = { origins: ['<all_urls>'] };
const status = document.getElementById('status');
const grant = document.getElementById('grant');
const after = document.getElementById('after');

async function check() {
  const ok = await api.permissions.contains(ORIGINS);
  status.textContent = ok ? 'Ready: OpenClip can use it.' : 'One step left: allow the helper to work on websites (it only acts inside OpenClip tabs).';
  status.className = ok ? 'ok' : 'bad';
  grant.hidden = ok;
  after.hidden = !ok;
}
grant.addEventListener('click', async () => {
  try { await api.permissions.request(ORIGINS); } catch (e) { status.textContent = String(e); }
  check();
});
check();
