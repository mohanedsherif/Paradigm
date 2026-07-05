async function requestJson(pathname) {
  const response = await fetch(pathname);

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.json();
}

export function getHealth() {
  return requestJson('/api/health');
}

export function getMessage() {
  return requestJson('/api/message');
}
