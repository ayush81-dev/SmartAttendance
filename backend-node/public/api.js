export async function request(path, data) {
  let response, result;
  try {
    response = await fetch(path, {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : {},
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(22000)
    });
    result = await response.json();
  } catch {
    throw new Error('Cannot reach the register. Check the server and retry.');
  }
  if (response.status === 401 && path !== '/login') {
    location.replace('/login.html');
  }
  if (!response.ok) throw new Error(result.error || 'Request failed. Try again.');
  return result;
}
