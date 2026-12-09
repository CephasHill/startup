const { WebSocket, WebSocketServer } = require('ws');
const DB = require('./database');

const connectionsByEmail = new Map();

function getToken(cookieHeader) {
  const cookies = (cookieHeader || '').split(';');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === 'token') {
      return cookie.slice(separator + 1).trim();
    }
  }
  return null;
}

function rejectUpgrade(socket, statusCode, statusText) {
  if (socket.destroyed) return;
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
  socket.destroy();
}

function originMatchesHost(request) {
  if (!request.headers.origin) return true;
  try {
    return new URL(request.headers.origin).host === request.headers.host;
  } catch (error) {
    return false;
  }
}

function removeConnection(email, connection) {
  const connections = connectionsByEmail.get(email);
  if (!connections) return;
  connections.delete(connection);
  if (connections.size === 0) connectionsByEmail.delete(email);
}

function attachWebSocketServer(server) {
  const webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
  });

  server.on('upgrade', (request, socket, head) => {
    const requestUrl = new URL(request.url, 'http://localhost');
    if (requestUrl.pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }
    if (!originMatchesHost(request)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    const token = getToken(request.headers.cookie);
    if (!token) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    DB.getUserByToken(token)
      .then((user) => {
        if (socket.destroyed) return;
        if (!user) {
          rejectUpgrade(socket, 401, 'Unauthorized');
          return;
        }

        webSocketServer.handleUpgrade(request, socket, head, (connection) => {
          connection.userEmail = user.email;
          webSocketServer.emit('connection', connection, request);
        });
      })
      .catch((error) => {
        console.error('Unable to authenticate WebSocket connection', error);
        rejectUpgrade(socket, 500, 'Internal Server Error');
      });
  });

  webSocketServer.on('connection', (connection) => {
    const email = connection.userEmail;
    const userConnections = connectionsByEmail.get(email) || new Set();
    const lastTypingSentAtByRecipient = new Map();
    userConnections.add(connection);
    connectionsByEmail.set(email, userConnections);

    connection.on('message', (data, isBinary) => {
      if (isBinary) return;

      let event;
      try {
        event = JSON.parse(data.toString());
      } catch (error) {
        console.error(`Invalid WebSocket event from ${email}`, error);
        return;
      }

      if (!event || event.type !== 'typing' ||
          typeof event.recipientEmail !== 'string' ||
          !event.recipientEmail.trim() ||
          typeof event.isTyping !== 'boolean') {
        return;
      }

      if (event.isTyping) {
        const now = Date.now();
        const lastSentAt = lastTypingSentAtByRecipient.get(event.recipientEmail) || 0;
        if (now - lastSentAt < 750) return;
        lastTypingSentAtByRecipient.set(event.recipientEmail, now);
      }

      DB.areFriends(email, event.recipientEmail)
        .then((friends) => {
          if (!friends) return;
          sendToUser(event.recipientEmail, {
            type: 'typing',
            senderEmail: email,
            recipientEmail: event.recipientEmail,
            isTyping: event.isTyping,
          });
        })
        .catch((error) => {
          console.error(`Unable to authorize typing update from ${email}`, error);
        });
    });

    connection.on('close', () => removeConnection(email, connection));
    connection.on('error', (error) => {
      console.error(`WebSocket connection error for ${email}`, error);
    });
  });

  return webSocketServer;
}

function sendToUser(email, event) {
  const userConnections = connectionsByEmail.get(email);
  if (!userConnections) return;

  const payload = JSON.stringify(event);
  for (const connection of userConnections) {
    if (connection.readyState !== WebSocket.OPEN) continue;
    connection.send(payload, (error) => {
      if (error) console.error(`Unable to send WebSocket message to ${email}`, error);
    });
  }
}

function closeUserConnections(email) {
  const userConnections = connectionsByEmail.get(email);
  if (!userConnections) return;

  for (const connection of userConnections) {
    connection.close(1008, 'Session ended');
  }
}

module.exports = {
  attachWebSocketServer,
  sendToUser,
  closeUserConnections,
};
