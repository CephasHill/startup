const http = require('http');
const app = require('./service');
const DB = require('./database');
const { attachWebSocketServer } = require('./websocket');

const port = process.argv[2] || 4000;
const server = http.createServer(app);
attachWebSocketServer(server);

DB.testConnection()
  .then(() => {
    server.listen(port, () => {
      console.log(`Server is running on port ${port}`);
    });
  })
  .catch((error) => {
    console.error(`Unable to connect to MongoDB: ${error.message}`);
    process.exit(1);
  });
