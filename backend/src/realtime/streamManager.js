/**
 * Gerenciador de conexões Server-Sent Events (SSE) para entrega em tempo real
 * ao aplicativo móvel assim que o bebedouro envia a leitura do fluxômetro (RNF02 < 5s).
 */
export function createStreamManager() {
  const clientsByUser = new Map();

  function addClient(userId, res) {
    const key = String(userId);
    let clients = clientsByUser.get(key);
    if (!clients) {
      clients = new Set();
      clientsByUser.set(key, clients);
    }
    clients.add(res);

    return () => {
      const set = clientsByUser.get(key);
      if (!set) return;
      set.delete(res);
      if (set.size === 0) {
        clientsByUser.delete(key);
      }
    };
  }

  function emitToUser(userId, eventName, payload) {
    const clients = clientsByUser.get(String(userId));
    if (!clients || clients.size === 0) return 0;

    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    let delivered = 0;
    for (const res of clients) {
      if (!res.writableEnded) {
        res.write(frame);
        delivered += 1;
      }
    }
    return delivered;
  }

  function closeAll() {
    for (const clients of clientsByUser.values()) {
      for (const res of clients) {
        if (!res.writableEnded) res.end();
      }
    }
    clientsByUser.clear();
  }

  function clientCount(userId) {
    if (userId !== undefined) {
      return clientsByUser.get(String(userId))?.size ?? 0;
    }
    let total = 0;
    for (const set of clientsByUser.values()) total += set.size;
    return total;
  }

  return { addClient, emitToUser, closeAll, clientCount };
}
