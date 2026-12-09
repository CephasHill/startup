const app = require('./service');
const DB = require('./database');

const port = process.argv[2] || 4000;

DB.testConnection()
  .then(() => {
    app.listen(port, () => {
      console.log(`Server is running on port ${port}`);
    });
  })
  .catch((error) => {
    console.error(`Unable to connect to MongoDB: ${error.message}`);
    process.exit(1);
  });
