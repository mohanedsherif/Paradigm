const rooms = new Map();

export function requestConversationRoom(requestId) {
  return `request-conversation:${String(requestId)}`;
}

export function subscribeToRequestConversation(requestId, response, { authorize = null } = {}) {
  const room = requestConversationRoom(requestId);
  const clients = rooms.get(room) || new Set();
  const subscription = { response, authorize };
  clients.add(subscription);
  rooms.set(room, clients);
  return () => {
    clients.delete(subscription);
    if (!clients.size) rooms.delete(room);
  };
}

export function publishRequestConversationEvent(requestId, type, payload = {}) {
  const room = requestConversationRoom(requestId);
  const encoded = `event: ${type}\ndata: ${JSON.stringify({ room, type, requestId, ...payload })}\n\n`;
  const clients = rooms.get(room) || new Set();
  let delivered = 0;
  for (const subscription of [...clients]) {
    try {
      subscription.authorize?.();
      subscription.response.write(encoded);
      delivered += 1;
    } catch {
      clients.delete(subscription);
      try { subscription.response.end(); } catch { /* already disconnected */ }
    }
  }
  if (!clients.size) rooms.delete(room);
  return delivered;
}
