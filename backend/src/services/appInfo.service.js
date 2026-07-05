export function getAppHealth() {
  return { status: 'online' };
}

export function getAppMessage() {
  return {
    message: 'The React frontend is connected to the Node.js backend.'
  };
}
